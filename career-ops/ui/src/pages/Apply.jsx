import React, { useState } from 'react';
import { api } from '../api.js';

export default function Apply() {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  async function handleApply(e) {
    e.preventDefault();
    if (!url.trim()) return;
    setLoading(true);
    setResult(null);
    setError('');
    try {
      const r = await api.applyToJob(null, url.trim());
      setResult(r);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-2xl space-y-6">
      <h1 className="text-2xl font-bold">Apply to a Job</h1>
      <p className="text-gray-400 text-sm">
        Paste a job URL below. The system will open the application form, fill it with your CV and profile data, and either submit automatically or wait for your review — depending on your settings.
      </p>

      <form onSubmit={handleApply} className="space-y-4">
        <div>
          <label className="block text-sm text-gray-400 mb-1">Job URL</label>
          <input
            type="url"
            value={url}
            onChange={e => setUrl(e.target.value)}
            placeholder="https://jobs.lever.co/company/job-id"
            className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2.5 text-sm focus:outline-none focus:border-blue-500"
            required
          />
        </div>
        <button
          type="submit"
          disabled={loading || !url.trim()}
          className="bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white px-6 py-2.5 rounded-lg text-sm font-medium transition-colors"
        >
          {loading ? '⏳ Processing...' : '🚀 Apply Now'}
        </button>
      </form>

      {result && (
        <div className="space-y-3">
          {result.needsLogin ? (
            <div className="bg-yellow-900 border border-yellow-700 rounded-xl p-4">
              <div className="font-semibold text-yellow-300">⚠️ Login Required</div>
              <div className="text-sm text-yellow-400 mt-1">{result.message}</div>
              <a href={result.redirectUrl} target="_blank" rel="noreferrer"
                className="text-xs text-blue-400 underline mt-2 block">
                Open manually → {result.redirectUrl}
              </a>
            </div>
          ) : (
            <div className="bg-green-900 border border-green-700 rounded-xl p-4 space-y-2">
              <div className="font-semibold text-green-300">✅ {result.message}</div>
              <div className="text-sm text-green-400 space-y-1">
                {result.company && <div>Company: {result.company} — {result.role}</div>}
                <div>CV tailored to JD: {result.cvTailored ? '✅ Yes' : '⚠️ No (LLM unavailable)'}</div>
                <div>Questions answered: {result.fieldsAnswered ?? 0}</div>
              </div>
              {result.browser_open && (
                <div className="text-sm text-yellow-300 bg-yellow-900/30 border border-yellow-800 rounded px-3 py-2">
                  ⚠️ Browser is open. Review and click Submit when ready.
                </div>
              )}
            </div>
          )}

          {/* Manual review queue */}
          {result.unansweredFields?.length > 0 && (
            <div className="bg-gray-900 border border-orange-800 rounded-xl p-4">
              <div className="font-semibold text-orange-300 mb-2">
                📝 {result.unansweredFields.length} fields need your manual input
              </div>
              <div className="text-xs text-gray-400 mb-3">
                These questions couldn't be answered automatically. Fill them in the browser window.
              </div>
              <div className="space-y-1">
                {result.unansweredFields.map((f, i) => (
                  <div key={i} className="flex items-center gap-2 text-sm">
                    <span className="text-orange-400">•</span>
                    <span className="text-gray-300">{f.label}</span>
                    <span className="text-gray-600 text-xs">({f.type})</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="bg-red-900 border border-red-700 rounded-xl p-4 text-red-300 text-sm">
          ❌ {error}
        </div>
      )}

      <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 text-sm text-gray-400 space-y-1">
        <div className="font-medium text-gray-300 mb-2">Supported platforms:</div>
        <div>✅ Greenhouse (boards.greenhouse.io)</div>
        <div>✅ Lever (jobs.lever.co)</div>
        <div>✅ Ashby (jobs.ashbyhq.com)</div>
        <div>⚠️ Workday, SmartRecruiters (basic fill)</div>
        <div className="mt-2 text-xs">
          Auto-submit is controlled in <a href="/settings" className="text-blue-400 underline">Settings → auto_apply_enabled</a>
        </div>
      </div>
    </div>
  );
}
