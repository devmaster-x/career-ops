/**
 * cvGenerator.js — Convert tailored cv.md to PDF using the HTML template
 *
 * Parses cv.md into structured sections and populates the cv-template.html
 * placeholders. Falls back to a minimal inline HTML if the template is missing.
 */

import { readFileSync, existsSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');

// ── Inline markdown helpers ──────────────────────────────────────

function inlineMd(text) {
  return text
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g,     '<em>$1</em>')
    .replace(/\[(.+?)\]\((.+?)\)/g, '<a href="$2">$1</a>');
}

function escHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// ── cv.md parser ─────────────────────────────────────────────────
// Returns a structured object with all sections.

function parseCvMd(md) {
  const lines = md.split('\n');

  const result = {
    name: '',
    title: '',
    email: '',
    phone: '',
    github: '',
    linkedin: '',
    location: '',
    summary: '',
    experience: [],   // [{ company, location, role, period, bullets[] }]
    projects: [],     // [{ name, url, description }]
    education: [],    // [{ degree, institution, location, period, description }]
    skills: [],       // [{ category, items }]
    certifications: [],
  };

  let currentSection = null;
  let currentJob = null;
  let currentEdu = null;
  let currentSkillCat = null;
  let buffer = [];

  const flushBuffer = () => {
    const text = buffer.join('\n').trim();
    buffer = [];
    return text;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // ── H1: candidate name ──────────────────────────────────────
    if (/^# /.test(trimmed)) {
      result.name = trimmed.replace(/^# (CV\s*[—–-]\s*)?/, '').trim();
      continue;
    }

    // ── H2: section headers ─────────────────────────────────────
    if (/^## /.test(trimmed)) {
      // Flush any pending buffer into the previous section
      const text = flushBuffer();
      if (currentSection === 'summary' && text) result.summary = text;

      const sectionName = trimmed.replace(/^## /, '').toLowerCase();
      if (sectionName.includes('summary') || sectionName.includes('profile')) {
        currentSection = 'summary';
      } else if (sectionName.includes('experience') || sectionName.includes('work')) {
        currentSection = 'experience';
        currentJob = null;
      } else if (sectionName.includes('project')) {
        currentSection = 'projects';
      } else if (sectionName.includes('education')) {
        currentSection = 'education';
        currentEdu = null;
      } else if (sectionName.includes('skill')) {
        currentSection = 'skills';
        currentSkillCat = null;
      } else if (sectionName.includes('certif')) {
        currentSection = 'certifications';
      } else {
        currentSection = null;
      }
      continue;
    }

    // ── Header metadata (Title, Email, Phone, etc.) ─────────────
    if (/^\*\*Title:\*\*/.test(trimmed)) {
      result.title = trimmed.replace(/^\*\*Title:\*\*\s*/, '');
      continue;
    }
    if (/^\*\*Email:\*\*/.test(trimmed)) {
      result.email = trimmed.replace(/^\*\*Email:\*\*\s*/, '');
      continue;
    }
    if (/^\*\*Phone:\*\*/.test(trimmed)) {
      result.phone = trimmed.replace(/^\*\*Phone:\*\*\s*/, '');
      continue;
    }
    if (/^\*\*GitHub:\*\*/.test(trimmed)) {
      result.github = trimmed.replace(/^\*\*GitHub:\*\*\s*/, '');
      continue;
    }
    if (/^\*\*LinkedIn:\*\*/.test(trimmed)) {
      result.linkedin = trimmed.replace(/^\*\*LinkedIn:\*\*\s*/, '');
      continue;
    }
    if (/^\*\*Location:\*\*/.test(trimmed)) {
      result.location = trimmed.replace(/^\*\*Location:\*\*\s*/, '');
      continue;
    }

    // ── Horizontal rule ─────────────────────────────────────────
    if (trimmed === '---') continue;

    // ── Empty line ───────────────────────────────────────────────
    if (!trimmed) {
      if (currentSection === 'summary') buffer.push('');
      continue;
    }

    // ── Section-specific parsing ─────────────────────────────────

    if (currentSection === 'summary') {
      buffer.push(trimmed);
      continue;
    }

    if (currentSection === 'experience') {
      // H3 = company + location line: "### CompanyName — Location"
      if (/^### /.test(trimmed)) {
        currentJob = {
          company: '',
          location: '',
          role: '',
          period: '',
          bullets: [],
        };
        result.experience.push(currentJob);
        const header = trimmed.replace(/^### /, '');
        // Split on em-dash, en-dash, or " - "
        const dashIdx = header.search(/\s[—–-]\s/);
        if (dashIdx > -1) {
          currentJob.company = header.slice(0, dashIdx).trim();
          currentJob.location = header.slice(dashIdx).replace(/^\s*[—–-]\s*/, '').trim();
        } else {
          currentJob.company = header.trim();
        }
        continue;
      }
      if (currentJob) {
        // Bold line = role title
        if (/^\*\*/.test(trimmed) && !trimmed.startsWith('- ')) {
          currentJob.role = trimmed.replace(/\*\*/g, '').replace(/\s*\\$/, '').trim();
          continue;
        }
        // Date line: "2022-11 – Present" or "2022-11 – 2024-04"
        if (/^\d{4}[-/]\d{2}/.test(trimmed)) {
          currentJob.period = trimmed;
          continue;
        }
        // Bullet point
        if (/^- /.test(trimmed)) {
          currentJob.bullets.push(trimmed.replace(/^- /, '').trim());
          continue;
        }
      }
      continue;
    }

    if (currentSection === 'projects') {
      // "- **name** — url" or "- **name** — description"
      if (/^- \*\*/.test(trimmed)) {
        const inner = trimmed.replace(/^- /, '');
        // Extract bold name
        const nameMatch = inner.match(/^\*\*(.+?)\*\*/);
        const projName = nameMatch ? nameMatch[1] : '';
        // Extract URL if present
        const urlMatch = inner.match(/https?:\/\/[^\s]+/);
        const url = urlMatch ? urlMatch[0] : '';
        // Description: everything after the name/url
        let desc = inner
          .replace(/^\*\*(.+?)\*\*\s*[—–-]?\s*/, '')
          .replace(/https?:\/\/[^\s]+\s*/, '')
          .trim();
        result.projects.push({ name: projName, url, description: desc });
        continue;
      }
      // Continuation line (indented description)
      if (result.projects.length > 0 && !trimmed.startsWith('-')) {
        const last = result.projects[result.projects.length - 1];
        last.description = (last.description ? last.description + ' ' : '') + trimmed;
      }
      continue;
    }

    if (currentSection === 'education') {
      // Bold line = degree
      if (/^\*\*/.test(trimmed) && !trimmed.startsWith('- ')) {
        currentEdu = {
          degree: trimmed.replace(/\*\*/g, '').trim(),
          institution: '',
          location: '',
          period: '',
          description: '',
        };
        result.education.push(currentEdu);
        continue;
      }
      if (currentEdu) {
        // "University — Location" line
        if (!currentEdu.institution && !trimmed.startsWith('Relevant') && !trimmed.startsWith('-')) {
          const dashIdx = trimmed.search(/\s[—–-]\s/);
          if (dashIdx > -1) {
            currentEdu.institution = trimmed.slice(0, dashIdx).trim();
            currentEdu.location = trimmed.slice(dashIdx).replace(/^\s*[—–-]\s*/, '').trim();
          } else {
            currentEdu.institution = trimmed;
          }
          continue;
        }
        // Date line
        if (/^\d{4}/.test(trimmed)) {
          currentEdu.period = trimmed;
          continue;
        }
        // Description / coursework
        if (trimmed) {
          currentEdu.description = (currentEdu.description ? currentEdu.description + ' ' : '') + trimmed;
        }
      }
      continue;
    }

    if (currentSection === 'skills') {
      // H3 = skill category
      if (/^### /.test(trimmed)) {
        currentSkillCat = { category: trimmed.replace(/^### /, '').trim(), items: '' };
        result.skills.push(currentSkillCat);
        continue;
      }
      if (currentSkillCat && trimmed) {
        currentSkillCat.items = trimmed;
      }
      continue;
    }

    if (currentSection === 'certifications') {
      if (/^- /.test(trimmed)) {
        result.certifications.push(trimmed.replace(/^- /, '').trim());
      }
      continue;
    }
  }

  // Flush summary buffer
  const remaining = flushBuffer();
  if (currentSection === 'summary' && remaining) result.summary = remaining;

  return result;
}

// ── HTML builders ────────────────────────────────────────────────

function buildExperienceHtml(jobs) {
  return jobs.map(job => `
    <div class="job">
      <div class="job-header">
        <span class="job-company">${escHtml(job.company)}</span>
        <span class="job-period">${escHtml(job.period)}</span>
      </div>
      <div class="job-role">${inlineMd(escHtml(job.role))}${job.location ? ` <span class="job-location">· ${escHtml(job.location)}</span>` : ''}</div>
      ${job.bullets.length ? `<ul>${job.bullets.map(b => `<li>${inlineMd(escHtml(b))}</li>`).join('\n')}</ul>` : ''}
    </div>`).join('\n');
}

function buildProjectsHtml(projects) {
  return projects.map(p => `
    <div class="project">
      <span class="project-title">${escHtml(p.name)}</span>${p.url ? ` <a href="${p.url}" class="project-badge">↗ link</a>` : ''}
      ${p.description ? `<div class="project-desc">${inlineMd(escHtml(p.description))}</div>` : ''}
    </div>`).join('\n');
}

function buildEducationHtml(edu) {
  return edu.map(e => `
    <div class="edu-item">
      <div class="edu-header">
        <span class="edu-title">${escHtml(e.degree)}</span>
        ${e.period ? `<span class="edu-year">${escHtml(e.period)}</span>` : ''}
      </div>
      <div class="edu-org">${escHtml(e.institution)}${e.location ? ` · ${escHtml(e.location)}` : ''}</div>
      ${e.description ? `<div class="edu-desc">${escHtml(e.description)}</div>` : ''}
    </div>`).join('\n');
}

function buildSkillsHtml(skills) {
  return `<div class="skills-grid">${
    skills.map(s => `<span class="skill-item"><span class="skill-category">${escHtml(s.category)}:</span> ${escHtml(s.items)}</span>`).join('\n')
  }</div>`;
}

function buildCompetenciesHtml(skills) {
  // Flatten all skill items into competency tags
  const tags = skills.flatMap(s => s.items.split(',').map(t => t.trim()).filter(Boolean));
  return tags.map(t => `<span class="competency-tag">${escHtml(t)}</span>`).join('\n');
}

function buildCertificationsHtml(certs) {
  if (!certs.length) return '';
  return certs.map(c => `<div class="cert-item"><span class="cert-title">${inlineMd(escHtml(c))}</span></div>`).join('\n');
}

// ── Main export ──────────────────────────────────────────────────

export async function generateTailoredPdf(tailoredCvMarkdown, outputPath) {
  const outputDir = dirname(outputPath);
  if (!existsSync(outputDir)) mkdirSync(outputDir, { recursive: true });

  const cv = parseCvMd(tailoredCvMarkdown);

  const templatePath = join(ROOT, 'templates', 'cv-template.html');
  let html;

  if (existsSync(templatePath)) {
    let template = readFileSync(templatePath, 'utf-8');

    // Resolve linkedin display text
    const linkedinDisplay = cv.linkedin
      ? cv.linkedin.replace(/^https?:\/\//, '').replace(/\/$/, '')
      : '';
    const githubDisplay = cv.github
      ? cv.github.replace(/^https?:\/\//, '').replace(/\/$/, '')
      : '';

    // Build contact row — only include non-empty items
    const contactParts = [
      cv.phone,
      cv.email,
      cv.linkedin ? `<a href="${cv.linkedin}">${linkedinDisplay}</a>` : '',
      cv.github   ? `<a href="${cv.github}">${githubDisplay}</a>` : '',
      cv.location,
    ].filter(Boolean);

    const contactRow = contactParts.join(' <span class="separator">|</span> ');

    // Replace all template placeholders
    template = template
      .replace(/\{\{NAME\}\}/g,               escHtml(cv.name))
      .replace(/\{\{LANG\}\}/g,               'en')
      .replace(/\{\{PAGE_WIDTH\}\}/g,         '210mm')
      .replace(/\{\{PHONE\}\}/g,              escHtml(cv.phone))
      .replace(/\{\{EMAIL\}\}/g,              escHtml(cv.email))
      .replace(/\{\{LINKEDIN_URL\}\}/g,       cv.linkedin || '#')
      .replace(/\{\{LINKEDIN_DISPLAY\}\}/g,   linkedinDisplay)
      .replace(/\{\{PORTFOLIO_URL\}\}/g,      cv.github || '#')
      .replace(/\{\{PORTFOLIO_DISPLAY\}\}/g,  githubDisplay)
      .replace(/\{\{LOCATION\}\}/g,           escHtml(cv.location || ''))
      .replace(/\{\{SUMMARY_TEXT\}\}/g,       inlineMd(escHtml(cv.summary)))
      .replace(/\{\{COMPETENCIES\}\}/g,       buildCompetenciesHtml(cv.skills))
      .replace(/\{\{EXPERIENCE\}\}/g,         buildExperienceHtml(cv.experience))
      .replace(/\{\{PROJECTS\}\}/g,           buildProjectsHtml(cv.projects))
      .replace(/\{\{EDUCATION\}\}/g,          buildEducationHtml(cv.education))
      .replace(/\{\{CERTIFICATIONS\}\}/g,     buildCertificationsHtml(cv.certifications))
      .replace(/\{\{SKILLS\}\}/g,             buildSkillsHtml(cv.skills))
      // Section title labels
      .replace(/\{\{SECTION_SUMMARY\}\}/g,        'Professional Summary')
      .replace(/\{\{SECTION_COMPETENCIES\}\}/g,   'Core Competencies')
      .replace(/\{\{SECTION_EXPERIENCE\}\}/g,     'Work Experience')
      .replace(/\{\{SECTION_PROJECTS\}\}/g,       'Projects')
      .replace(/\{\{SECTION_EDUCATION\}\}/g,      'Education')
      .replace(/\{\{SECTION_CERTIFICATIONS\}\}/g, 'Certifications')
      .replace(/\{\{SECTION_SKILLS\}\}/g,         'Skills');

    // Remove empty sections (certifications if none)
    if (!cv.certifications.length) {
      template = template.replace(
        /<div class="section avoid-break">\s*<div class="section-title">Certifications<\/div>\s*<\/div>/s,
        ''
      );
    }

    html = template;
  } else {
    // Fallback: minimal inline HTML with all experience rendered
    const expHtml = buildExperienceHtml(cv.experience);
    const projHtml = buildProjectsHtml(cv.projects);
    const eduHtml  = buildEducationHtml(cv.education);
    const skillHtml = buildSkillsHtml(cv.skills);

    html = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<style>
  body { font-family: Arial, sans-serif; font-size: 11px; line-height: 1.5; margin: 0; padding: 20px 40px; color: #222; }
  h1 { font-size: 22px; margin-bottom: 4px; }
  h2 { font-size: 13px; border-bottom: 1px solid #ccc; padding-bottom: 2px; margin-top: 16px; text-transform: uppercase; letter-spacing: 0.5px; }
  .job { margin-bottom: 14px; }
  .job-header { display: flex; justify-content: space-between; }
  .job-company { font-weight: 700; font-size: 12px; }
  .job-period { font-size: 10px; color: #777; }
  .job-role { font-size: 11px; font-weight: 600; margin-bottom: 4px; }
  ul { margin: 4px 0; padding-left: 18px; }
  li { margin-bottom: 2px; }
  a { color: #1a56db; text-decoration: none; }
  .project { margin-bottom: 10px; }
  .project-title { font-weight: 600; }
  .edu-item { margin-bottom: 8px; }
  .skills-grid { display: flex; flex-wrap: wrap; gap: 6px 14px; }
  .skill-category { font-weight: 600; }
</style>
</head>
<body>
  <h1>${escHtml(cv.name)}</h1>
  <p>${[cv.phone, cv.email, cv.linkedin, cv.github, cv.location].filter(Boolean).join(' | ')}</p>
  <h2>Professional Summary</h2>
  <p>${escHtml(cv.summary)}</p>
  <h2>Work Experience</h2>
  ${expHtml}
  <h2>Projects</h2>
  ${projHtml}
  <h2>Education</h2>
  ${eduHtml}
  <h2>Skills</h2>
  ${skillHtml}
</body>
</html>`;
  }

  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    throw new Error('Playwright not available for PDF generation');
  }

  const browser = await playwright.chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'networkidle' });
    await page.pdf({
      path: outputPath,
      format: 'A4',
      margin: { top: '15mm', bottom: '15mm', left: '15mm', right: '15mm' },
      printBackground: true,
    });
    console.log(`  CV PDF generated: ${outputPath}`);
    return outputPath;
  } finally {
    await browser.close();
  }
}
