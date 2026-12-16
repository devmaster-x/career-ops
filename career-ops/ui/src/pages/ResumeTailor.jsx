import React, { useState } from 'react';
import { api } from '../api.js';

// ── Score ring ───────────────────────────────────────────────────
function ScoreRing({ score, label, size = 'md' }) {
  const r = size === 'lg' ? 42 : 28;
  const circ = 2 * Math.PI * r;
  const fill = (score / 100) * circ;
  const color = score >= 80 ? '#22c55e' : score >= 60 ? '#3b82f6' : score >= 40 ? '#eab308' : '#ef4444';
  const dim = size === 'lg' ? 100 : 68;
  const cx = dim / 2;
  const strokeW = size === 'lg' ? 7 : 5;

  return (
    <div className="flex flex-col items-center gap-1">
      <svg width={dim} height={dim}>
        <circle cx={cx} cy={cx} r={r} fill="none" stroke="#374151" strokeWidth={strokeW} />
        <circle
          cx={cx} cy={cx} r={r} fill="none"
          stroke={color} strokeWidth={strokeW}
          strokeDasharray={`${fill} ${circ}`}
          strokeLinecap="round"
          transform={`rotate(-90 ${cx} ${cx})`}
        />
        <text x={cx} y={cx + 1} textAnchor="middle" dominantBaseline="middle"
          fill="white" fontSize={size === 'lg' ? 18 : 13} fontWeight="700">
          {score}
        </text>
      </svg>
      {label && <span className="text-xs text-gray-400 text-center leading-tight">{label}</span>}
    </div>
  );
}

// ── Score breakdown panel ────────────────────────────────────────
function ScorePanel({ score, title, accent }) {
  if (!score) return null;
  const { overall, breakdown } = score;
  const borderColor = accent === 'blue' ? 'border-blue-700/40' : 'border-green-700/40';
  const headerBg    = accent === 'blue' ? 'bg-blue-900/20' : 'bg-green-900/20';
  const titleColor  = accent === 'blue' ? 'text-blue-300' : 'text-green-300';

  return (
    <div className={`rounded-xl border ${borderColor} overflow-hidden`}>
      <div className={`${headerBg} px-4 py-3 flex items-center justify-between`}>
        <span className={`font-semibold text-sm ${titleColor}`}>{title}</span>
        <ScoreRing score={overall} size="md" />
      </div>
      <div className="p-4 space-y-4">
        {/* Required skills */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs text-gray-400 font-medium">Required Skills</span>
            <span className="text-xs font-bold text-white">{breakdown.required_skills?.score ?? 0}%</span>
          </div>
          <div className="flex flex-wrap gap-1">
            {(breakdown.required_skills?.matched || []).map(s => (
              <span key={s} className="text-xs bg-green-900/50 text-green-300 border border-green-700/40 px-1.5 py-0.5 rounded">✓ {s}</span>
            ))}
            {(breakdown.required_skills?.missing || []).map(s => (
              <span key={s} className="text-xs bg-red-900/30 text-red-400 border border-red-700/30 px-1.5 py-0.5 rounded">✗ {s}</span>
            ))}
          </div>
        </div>

        {/* Tech stack */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs text-gray-400 font-medium">Tech Stack</span>
            <span className="text-xs font-bold text-white">{breakdown.tech_stack?.score ?? 0}%</span>
          </div>
          <div className="flex flex-wrap gap-1">
            {(breakdown.tech_stack?.matched || []).map(s => (
              <span key={s} className="text-xs bg-blue-900/50 text-blue-300 border border-blue-700/40 px-1.5 py-0.5 rounded">✓ {s}</span>
            ))}
            {(breakdown.tech_stack?.missing || []).map(s => (
              <span key={s} className="text-xs bg-gray-800 text-gray-500 border border-gray-700 px-1.5 py-0.5 rounded">✗ {s}</span>
            ))}
          </div>
        </div>

        {/* Seniority */}
        <div className="flex items-center justify-between">
          <span className="text-xs text-gray-400 font-medium">Seniority Match</span>
          <span className={`text-xs font-bold px-2 py-0.5 rounded ${breakdown.seniority?.matched ? 'bg-green-900/50 text-green-300' : 'bg-yellow-900/50 text-yellow-300'}`}>
            {breakdown.seniority?.matched ? `✓ ${breakdown.seniority.required}` : `⚠ ${breakdown.seniority?.required}`}
          </span>
        </div>

        {/* Nice to have */}
        {(breakdown.nice_to_have?.matched?.length > 0 || breakdown.nice_to_have?.missing?.length > 0) && (
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs text-gray-400 font-medium">Nice to Have</span>
              <span className="text-xs font-bold text-white">{breakdown.nice_to_have?.score ?? 0}%</span>
            </div>
            <div className="flex flex-wrap gap-1">
              {(breakdown.nice_to_have?.matched || []).map(s => (
                <span key={s} className="text-xs bg-purple-900/40 text-purple-300 border border-purple-700/30 px-1.5 py-0.5 rounded">✓ {s}</span>
              ))}
              {(breakdown.nice_to_have?.missing || []).map(s => (
                <span key={s} className="text-xs bg-gray-800 text-gray-600 border border-gray-700 px-1.5 py-0.5 rounded">{s}</span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── CV preview with simple diff highlighting ─────────────────────
function CvPreview({ original, tailored }) {
  const [view, setView] = useState('tailored'); // 'tailored' | 'original' | 'diff'

  const content = view === 'original' ? original : tailored;

  // Simple line-level diff: highlight lines that changed
  const origLines     = (original || '').split('\n');
  const tailoredLines = (tailored || '').split('\n');

  return (
    <div className="rounded-xl border border-gray-700 overflow-hidden">
      {/* Toolbar */}
      <div className="flex items-center justify-between px-4 py-2 bg-gray-800 border-b border-gray-700">
        <span className="text-sm font-medium text-gray-300">CV Preview</span>
        <div className="flex gap-1">
          {['tailored', 'original', 'diff'].map(v => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={`text-xs px-2.5 py-1 rounded capitalize transition-colors ${
                view === v ? 'bg-blue-600 text-white' : 'text-gray-400 hover:text-white hover:bg-gray-700'
              }`}
            >
              {v}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      <div className="overflow-auto max-h-[600px] p-4 bg-gray-950 font-mono text-xs leading-relaxed">
        {view === 'diff' ? (
          <div>
            {tailoredLines.map((line, i) => {
              const orig = origLines[i] || '';
              const changed = line !== orig;
              const added   = changed && line.trim() !== '';
              const removed = changed && orig.trim() !== '' && line.trim() === '';
              return (
                <div
                  key={i}
                  className={
                    removed ? 'bg-red-900/30 text-red-400 line-through' :
                    added   ? 'bg-green-900/20 text-green-300' :
                    'text-gray-400'
                  }
                >
                  {line || '\u00A0'}
                </div>
              );
            })}
          </div>
        ) : (
          <pre className="text-gray-300 whitespace-pre-wrap">{content}</pre>
        )}
      </div>
    </div>
  );
}

// ── Main page ────────────────────────────────────────────────────
export default function ResumeTailor() {
  const [jdText, setJdText]       = useState('');
  const [result, setResult]       = useState(null);
  const [loading, setLoading]     = useState(false);
  const [error, setError]         = useState('');
  const [downloading, setDownloading] = useState(false);

  async function handleTailor() {
    if (jdText.trim().length < 50) {
      setError('Please paste a job description (at least 50 characters).');
      return;
    }
    setLoading(true);
    setError('');
    setResult(null);
    try {
      const data = await api.tailorResume(jdText);
      setResult(data);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleDownload() {
    if (!result?.tailored_cv) return;
    setDownloading(true);
    try {
      const company = result.jd_analysis?.company?.toLowerCase().replace(/[^a-z0-9]/g, '-').slice(0, 20) || 'tailored';
      const filename = `cv-${company}.pdf`;
      const res = await api.downloadTailoredResume(result.tailored_cv, filename);
      if (!res.ok) throw new Error('Download failed');
      const blob = await res.blob();
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement('a');
      a.href = url; a.download = filename; a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError('Download failed: ' + e.message);
    } finally {
      setDownloading(false);
    }
  }

  const scoreDelta = result
    ? result.tailored_score.overall - result.original_score.overall
    : 0;

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Resume Tailor</h1>
          <p className="text-gray-500 text-sm mt-1">
            Paste a job description — get an ATS-optimized version of your CV aligned to the role.
          </p>
        </div>
        {result && (
          <button
            onClick={handleDownload}
            disabled={downloading}
            className="flex items-center gap-2 bg-green-700 hover:bg-green-600 disabled:opacity-50 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors"
          >
            {downloading ? '⏳ Generating...' : '📄 Download PDF'}
          </button>
        )}
      </div>

      {/* JD Input */}
      <div className="space-y-2">
        <label className="text-sm font-medium text-gray-300">Job Description</label>
        <textarea
          value={jdText}
          onChange={e => setJdText(e.target.value)}
          placeholder="Paste the full job description here — include requirements, responsibilities, and tech stack for best results..."
          rows={10}
          className="w-full bg-gray-800 border border-gray-700 rounded-xl px-4 py-3 text-sm text-gray-200 placeholder-gray-600 focus:outline-none focus:border-blue-500 resize-y font-mono leading-relaxed"
        />
        <div className="flex items-center justify-between">
          <span className="text-xs text-gray-600">{jdText.length} chars</span>
          <button
            onClick={handleTailor}
            disabled={loading || jdText.trim().length < 50}
            className="flex items-center gap-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed text-white px-5 py-2 rounded-lg text-sm font-medium transition-colors"
          >
            {loading ? (
              <>
                <span className="animate-spin">⏳</span>
                Tailoring CV...
              </>
            ) : (
              <>✨ Tailor Resume</>
            )}
          </button>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="bg-red-900/30 border border-red-700 rounded-lg px-4 py-3 text-red-300 text-sm">
          ⚠️ {error}
        </div>
      )}

      {/* Loading state */}
      {loading && (
        <div className="bg-gray-800 rounded-xl border border-gray-700 p-8 text-center space-y-3">
          <div className="text-3xl animate-pulse">🤖</div>
          <p className="text-gray-300 font-medium">Analyzing JD and tailoring your CV...</p>
          <p className="text-gray-500 text-sm">This takes 30–90 seconds depending on your LLM.</p>
        </div>
      )}

      {/* Results */}
      {result && !loading && (
        <div className="space-y-6">
          {/* JD Summary bar */}
          <div className="bg-gray-800 rounded-xl border border-gray-700 px-5 py-4 flex flex-wrap gap-4 items-center">
            <div>
              <div className="text-xs text-gray-500 uppercase tracking-wide">Company</div>
              <div className="text-white font-semibold">{result.jd_analysis?.company || '—'}</div>
            </div>
            <div>
              <div className="text-xs text-gray-500 uppercase tracking-wide">Role</div>
              <div className="text-white font-semibold">{result.jd_analysis?.role || '—'}</div>
            </div>
            <div>
              <div className="text-xs text-gray-500 uppercase tracking-wide">Seniority</div>
              <div className="text-white font-semibold capitalize">{result.jd_analysis?.seniority || '—'}</div>
            </div>
            <div className="ml-auto flex items-center gap-3">
              {!result.llm_used && (
                <span className="text-xs bg-yellow-900/40 text-yellow-400 border border-yellow-700/40 px-2 py-1 rounded">
                  ⚠ No LLM — showing score only
                </span>
              )}
              {scoreDelta > 0 && (
                <span className="text-sm font-bold text-green-400">
                  +{scoreDelta} ATS improvement
                </span>
              )}
            </div>
          </div>

          {/* Score comparison */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <ScorePanel score={result.original_score} title="Original CV Score" accent="blue" />
            <ScorePanel score={result.tailored_score} title="Tailored CV Score" accent="green" />
          </div>

          {/* Overall score comparison */}
          <div className="bg-gray-800 rounded-xl border border-gray-700 px-5 py-4 flex items-center justify-center gap-10">
            <div className="text-center">
              <div className="text-xs text-gray-500 mb-2">Before</div>
              <ScoreRing score={result.original_score.overall} size="lg" />
            </div>
            <div className="text-3xl text-gray-600">→</div>
            <div className="text-center">
              <div className="text-xs text-gray-500 mb-2">After</div>
              <ScoreRing score={result.tailored_score.overall} size="lg" />
            </div>
            {scoreDelta !== 0 && (
              <div className={`text-2xl font-bold ${scoreDelta > 0 ? 'text-green-400' : 'text-red-400'}`}>
                {scoreDelta > 0 ? '+' : ''}{scoreDelta}
              </div>
            )}
          </div>

          {/* Tech stack from JD */}
          {(result.jd_analysis?.tech_stack?.length > 0) && (
            <div className="bg-gray-800 rounded-xl border border-gray-700 px-5 py-4">
              <div className="text-xs text-gray-500 uppercase tracking-wide mb-3">JD Tech Stack</div>
              <div className="flex flex-wrap gap-2">
                {result.jd_analysis.tech_stack.map(t => (
                  <span key={t} className="text-xs bg-gray-700 text-gray-300 px-2 py-1 rounded">{t}</span>
                ))}
              </div>
            </div>
          )}

          {/* CV Preview */}
          <CvPreview original={result.original_cv} tailored={result.tailored_cv} />

          {/* Download button (bottom) */}
          <div className="flex justify-end">
            <button
              onClick={handleDownload}
              disabled={downloading}
              className="flex items-center gap-2 bg-green-700 hover:bg-green-600 disabled:opacity-50 text-white px-5 py-2.5 rounded-lg text-sm font-medium transition-colors"
            >
              {downloading ? '⏳ Generating PDF...' : '📄 Download Tailored PDF'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
