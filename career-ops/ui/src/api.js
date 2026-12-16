const BASE = '/api';

async function req(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export const api = {
  // Jobs
  getJobs: (params = {}) => req('/jobs?' + new URLSearchParams(params)),
  getJob: (id) => req(`/jobs/${id}`),
  getBestMatches: (limit = 20) => req(`/jobs/matches?limit=${limit}`),
  getScoredJobs: () => req('/jobs/scored'),
  updateJobStatus: (id, status) => req(`/jobs/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  deleteJob: (id) => req(`/jobs/${id}`, { method: 'DELETE' }),
  scanJobs: () => req('/jobs/scan', { method: 'POST' }),
  getStats: () => req('/jobs/stats'),
  getScanHistory: () => req('/jobs/scan-history'),

  // Apply
  applyToJob: (job_id, url) => req('/apply', { method: 'POST', body: JSON.stringify({ job_id, url }) }),
  getApplications: () => req('/apply'),

  // Settings
  getSettings: () => req('/settings'),
  updateSettings: (data) => req('/settings', { method: 'PUT', body: JSON.stringify(data) }),

  // Resume Tailor
  tailorResume: (jd_text) => req('/resume/tailor', { method: 'POST', body: JSON.stringify({ jd_text }) }),
  downloadTailoredResume: (tailored_cv, filename) => {
    // Use fetch directly to handle binary response
    return fetch(`${BASE}/resume/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tailored_cv, filename }),
    });
  },

  // Export
  exportExcel: () => {
    window.open('/api/export/excel', '_blank');
  },
};
