import React, { useEffect, useState } from 'react';
import { api } from '../api.js';

export default function Settings() {
  const [settings, setSettings]   = useState(null);
  const [saving, setSaving]       = useState(false);
  const [saved, setSaved]         = useState(false);
  const [llmStatus, setLlmStatus] = useState(null);

  useEffect(() => {
    api.getSettings().then(setSettings).catch(() => {});
    fetch('/api/llm-status').then(r => r.json()).then(setLlmStatus).catch(() => {});
  }, []);

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    try {
      await api.updateSettings(settings);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } finally {
      setSaving(false);
    }
  }

  function update(key, value) {
    setSettings(s => ({ ...s, [key]: value }));
  }

  if (!settings) return <p className="text-gray-500 text-sm">Loading settings...</p>;

  return (
    <div className="max-w-2xl space-y-6">
      <h1 className="text-2xl font-bold">Settings</h1>

      {/* LLM Status */}
      {llmStatus && (
        <div className={`rounded-xl border p-4 text-sm ${
          llmStatus.provider === 'ollama' ? 'bg-green-900/30 border-green-800' :
          llmStatus.provider === 'gemini' ? 'bg-blue-900/30 border-blue-800' :
          'bg-red-900/30 border-red-800'
        }`}>
          <div className="font-semibold mb-2">
            {llmStatus.provider === 'ollama' && '🟢 LLM: Ollama (local)'}
            {llmStatus.provider === 'gemini' && '🔵 LLM: Gemini (cloud)'}
            {llmStatus.provider === 'none'   && '🔴 LLM: Not available'}
          </div>
          {llmStatus.provider === 'ollama' && (
            <div className="text-gray-300 space-y-1">
              <div>Model: <span className="text-green-300">{llmStatus.ollama.model}</span></div>
              <div>Fallback: <span className="text-gray-400">{llmStatus.ollama.fallback}</span></div>
            </div>
          )}
          {llmStatus.provider === 'gemini' && (
            <div className="text-gray-300">Model: {llmStatus.gemini.model}</div>
          )}
          {llmStatus.provider === 'none' && (
            <div className="text-gray-300 space-y-1">
              <div>Install Ollama for free local LLM:</div>
              <a href="https://ollama.com" target="_blank" rel="noreferrer" className="text-blue-400 underline">
                https://ollama.com
              </a>
              <div className="font-mono text-xs bg-gray-900 rounded px-2 py-1 mt-1">
                ollama pull llama3.1:8b
              </div>
            </div>
          )}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">

        {/* Scan Settings */}
        <section className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
          <h2 className="font-semibold text-gray-200">🔍 Scan Settings</h2>

          <div>
            <label className="block text-sm text-gray-400 mb-1">
              Days Back to Scan <span className="text-gray-600">(scan_days_back)</span>
            </label>
            <input
              type="number"
              min="1" max="90"
              value={settings.scan_days_back ?? 14}
              onChange={e => update('scan_days_back', parseInt(e.target.value))}
              className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm w-24 focus:outline-none focus:border-blue-500"
            />
            <p className="text-xs text-gray-600 mt-1">Only include jobs posted within this many days</p>
          </div>

          <div>
            <label className="block text-sm text-gray-400 mb-1">
              Search Keywords <span className="text-gray-600">(one per line)</span>
            </label>
            <textarea
              rows={5}
              value={(settings.scan_keywords || []).join('\n')}
              onChange={e => update('scan_keywords', e.target.value.split('\n').map(s => s.trim()).filter(Boolean))}
              className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-blue-500 font-mono"
            />
          </div>

          <div>
            <label className="block text-sm text-gray-400 mb-1">Location Filter</label>
            <input
              type="text"
              value={settings.scan_location ?? 'remote'}
              onChange={e => update('scan_location', e.target.value)}
              className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm w-48 focus:outline-none focus:border-blue-500"
            />
          </div>
        </section>

        {/* Auto Scan */}
        <section className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
          <h2 className="font-semibold text-gray-200">⏰ Auto Scan</h2>

          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={!!settings.auto_scan_enabled}
              onChange={e => update('auto_scan_enabled', e.target.checked)}
              className="w-4 h-4 accent-blue-500"
            />
            <span className="text-sm">Enable automatic scanning</span>
          </label>

          <div>
            <label className="block text-sm text-gray-400 mb-1">Scan Interval (hours)</label>
            <input
              type="number"
              min="1" max="168"
              value={settings.auto_scan_interval_hours ?? 24}
              onChange={e => update('auto_scan_interval_hours', parseInt(e.target.value))}
              className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm w-24 focus:outline-none focus:border-blue-500"
            />
          </div>
        </section>

        {/* Apply Settings */}
        <section className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
          <h2 className="font-semibold text-gray-200">🚀 Apply Settings</h2>

          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={!!settings.auto_apply_enabled}
              onChange={e => update('auto_apply_enabled', e.target.checked)}
              className="w-4 h-4 accent-blue-500"
            />
            <span className="text-sm">Auto-submit applications (no manual review)</span>
          </label>
          {settings.auto_apply_enabled && (
            <p className="text-xs text-yellow-400 bg-yellow-900/30 border border-yellow-800 rounded px-3 py-2">
              ⚠️ Auto-submit is ON. Applications will be submitted automatically without review.
            </p>
          )}

          <div>
            <label className="block text-sm text-gray-400 mb-1">Minimum Score to Apply</label>
            <input
              type="number"
              min="0" max="5" step="0.1"
              value={settings.min_score_to_apply ?? 4.0}
              onChange={e => update('min_score_to_apply', parseFloat(e.target.value))}
              className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm w-24 focus:outline-none focus:border-blue-500"
            />
            <p className="text-xs text-gray-600 mt-1">Jobs scored below this threshold will be skipped</p>
          </div>
        </section>

        <div className="flex items-center gap-4">
          <button
            type="submit"
            disabled={saving}
            className="bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white px-6 py-2.5 rounded-lg text-sm font-medium transition-colors"
          >
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
          {saved && <span className="text-green-400 text-sm">✅ Saved!</span>}
        </div>
      </form>
    </div>
  );
}
