import React, { useEffect, useState, useMemo } from 'react';
import { api } from '../api.js';

const STATUS_COLORS = {
  new:       'bg-blue-900 text-blue-300',
  evaluated: 'bg-yellow-900 text-yellow-300',
  applied:   'bg-green-900 text-green-300',
  rejected:  'bg-red-900 text-red-300',
  discarded: 'bg-gray-800 text-gray-500',
};

const COLUMNS = [
  { key: 'match_score', label: 'Score'   },
  { key: 'title',       label: 'Title'   },
  { key: 'company',     label: 'Company' },
  { key: 'location',    label: 'Location'},
  { key: 'source',      label: 'Source'  },
  { key: 'status',      label: 'Status'  },
  { key: 'scanned_at',  label: 'Date'    },
];

const PRESET_LOCATIONS = ['Remote','Worldwide','United States','Europe','United Kingdom','Germany','Canada','Australia'];

function SortIcon({ dir }) {
  if (!dir) return <span className="text-gray-600 ml-1">↕</span>;
  return <span className="text-blue-400 ml-1">{dir === 'asc' ? '↑' : '↓'}</span>;
}

function ScoreBadge({ score }) {
  if (score == null) return <span className="text-gray-600 text-xs">—</span>;
  const color =
    score >= 80 ? 'bg-green-800 text-green-200 border-green-700' :
    score >= 60 ? 'bg-blue-800 text-blue-200 border-blue-700' :
    score >= 40 ? 'bg-yellow-800 text-yellow-200 border-yellow-700' :
    score > 0   ? 'bg-gray-700 text-gray-300 border-gray-600' :
                  'bg-red-950 text-red-400 border-red-900';
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded border text-xs font-bold tabular-nums ${color}`}>
      {score}
    </span>
  );
}

function ReasonTags({ reasons }) {
  if (!reasons || reasons.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1 mt-0.5">
      {reasons.slice(0, 3).map((r, i) => (
        <span key={i} className="text-xs bg-gray-800 text-gray-500 px-1.5 py-0.5 rounded leading-tight">
          {r}
        </span>
      ))}
    </div>
  );
}

function BestMatchesSection({ jobs, onApply, applying }) {
  const [collapsed, setCollapsed] = useState(false);
  const top = useMemo(() =>
    jobs
      .filter(j => j.status !== 'discarded' && j.status !== 'applied' && (j.match_score || 0) >= 60)
      .slice(0, 15),
    [jobs]
  );

  if (top.length === 0) return null;

  return (
    <div className="bg-gray-900 rounded-xl border border-yellow-700/50 overflow-hidden">
      <div
        className="flex items-center justify-between px-4 py-3 bg-yellow-900/20 border-b border-yellow-700/30 cursor-pointer select-none"
        onClick={() => setCollapsed(c => !c)}
      >
        <div className="flex items-center gap-2">
          <span className="text-yellow-400">⭐</span>
          <span className="font-semibold text-yellow-300 text-sm">Best Matches</span>
          <span className="text-xs text-yellow-600 bg-yellow-900/40 px-2 py-0.5 rounded-full">
            {top.length} jobs · score ≥ 60
          </span>
        </div>
        <span className="text-gray-500 text-xs">{collapsed ? '▼ Show' : '▲ Hide'}</span>
      </div>
      {!collapsed && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-800/60 text-gray-400">
              <tr>
                <th className="px-4 py-2 text-left">Score</th>
                <th className="px-4 py-2 text-left">Title</th>
                <th className="px-4 py-2 text-left">Company</th>
                <th className="px-4 py-2 text-left">Location</th>
                <th className="px-4 py-2 text-left">Why it matches</th>
                <th className="px-4 py-2 text-left">Actions</th>
              </tr>
            </thead>
            <tbody>
              {top.map(job => (
                <tr key={job.id} className="border-t border-gray-800 hover:bg-yellow-900/10">
                  <td className="px-4 py-2"><ScoreBadge score={job.match_score} /></td>
                  <td className="px-4 py-2 max-w-xs">
                    <a href={job.url} target="_blank" rel="noreferrer"
                      className="text-blue-400 hover:underline line-clamp-1">{job.title}</a>
                  </td>
                  <td className="px-4 py-2 text-gray-300 whitespace-nowrap">{job.company}</td>
                  <td className="px-4 py-2 text-gray-400 whitespace-nowrap max-w-[120px] truncate">{job.location}</td>
                  <td className="px-4 py-2 max-w-xs">
                    <div className="flex flex-wrap gap-1">
                      {(job.match_reasons || []).map((r, i) => (
                        <span key={i} className="text-xs bg-gray-800 text-gray-400 px-1.5 py-0.5 rounded">{r}</span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-2">
                    <button
                      onClick={() => onApply(job)}
                      disabled={applying === job.id}
                      className="text-xs bg-yellow-700 hover:bg-yellow-600 disabled:opacity-50 text-white px-2 py-1 rounded"
                    >
                      {applying === job.id ? '...' : 'Apply'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function Jobs() {
  const [jobs, setJobs]           = useState([]);
  const [filters, setFilters]     = useState({ status: '', source: '', search: '', location: '', minScore: '' });
  const [sort, setSort]           = useState({ key: 'match_score', dir: 'desc' });
  const [loading, setLoading]     = useState(true);
  const [error, setError]         = useState('');
  const [applying, setApplying]   = useState(null);
  const [locations, setLocations] = useState([]);

  // State changes only in the response callbacks, so load() may run from the mount effect.
  function load() {
    api.getScoredJobs()
      .then(data => { setJobs(data); setError(''); })
      .catch(err => {
        console.warn('Scored endpoint failed, falling back to plain jobs:', err.message);
        return api.getJobs({})
          .then(data => { setJobs(data.map(j => ({ ...j, match_score: null, match_reasons: [] }))); setError(''); })
          .catch(e => setError('Failed to load jobs: ' + e.message));
      })
      .finally(() => setLoading(false));
  }

  useEffect(() => { load(); }, []);

  useEffect(() => {
    fetch('/api/jobs/countries')
      .then(r => r.json())
      .then(data => {
        const countrySet = new Set();
        for (const loc of data) {
          loc.split(/[,/|]/).map(s => s.trim()).filter(Boolean).forEach(p => {
            if (p.length > 1) countrySet.add(p);
          });
        }
        setLocations([...countrySet].sort());
      })
      .catch(() => {});
  }, []);

  function handleSort(key) {
    setSort(s => s.key === key
      ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' }
      : { key, dir: key === 'match_score' ? 'desc' : 'asc' }
    );
  }

  // Client-side filtering (data already loaded)
  const filtered = useMemo(() => {
    return jobs.filter(job => {
      if (filters.status   && job.status !== filters.status) return false;
      if (filters.source   && job.source !== filters.source) return false;
      if (filters.location && !job.location?.toLowerCase().includes(filters.location.toLowerCase())) return false;
      if (filters.search) {
        const q = filters.search.toLowerCase();
        if (!job.title?.toLowerCase().includes(q) && !job.company?.toLowerCase().includes(q)) return false;
      }
      if (filters.minScore) {
        const min = parseInt(filters.minScore);
        if ((job.match_score || 0) < min) return false;
      }
      return true;
    });
  }, [jobs, filters]);

  const sorted = useMemo(() => {
    const { key, dir } = sort;
    return [...filtered].sort((a, b) => {
      const av = key === 'match_score'
        ? (a[key] ?? -1)
        : (a[key] || '').toString().toLowerCase();
      const bv = key === 'match_score'
        ? (b[key] ?? -1)
        : (b[key] || '').toString().toLowerCase();
      if (av < bv) return dir === 'asc' ? -1 : 1;
      if (av > bv) return dir === 'asc' ? 1 : -1;
      return 0;
    });
  }, [filtered, sort]);

  const hasFilters = filters.search || filters.status || filters.source || filters.location || filters.minScore;

  async function handleApply(job) {
    setApplying(job.id);
    try {
      await api.applyToJob(job.id, job.url);
      load();
    } catch (e) {
      alert('Apply failed: ' + e.message);
    } finally {
      setApplying(null);
    }
  }

  async function handleDiscard(job) {
    await api.updateJobStatus(job.id, 'discarded');
    load();
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">
          Jobs <span className="text-gray-500 text-base font-normal">({sorted.length})</span>
        </h1>
        <button onClick={api.exportExcel} className="bg-green-700 hover:bg-green-600 text-white px-3 py-1.5 rounded-lg text-sm">
          📥 Export Excel
        </button>
      </div>

      {/* Best Matches panel — driven from already-scored jobs */}
      {!loading && <BestMatchesSection jobs={jobs} onApply={handleApply} applying={applying} />}

      {/* Filters */}
      <div className="flex gap-3 flex-wrap items-center">
        <input
          placeholder="Search title or company..."
          value={filters.search}
          onChange={e => setFilters(f => ({ ...f, search: e.target.value }))}
          className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-sm w-52 focus:outline-none focus:border-blue-500"
        />
        <select
          value={filters.status}
          onChange={e => setFilters(f => ({ ...f, status: e.target.value }))}
          className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-blue-500"
        >
          <option value="">All Statuses</option>
          <option value="new">New</option>
          <option value="evaluated">Evaluated</option>
          <option value="applied">Applied</option>
          <option value="rejected">Rejected</option>
          <option value="discarded">Discarded</option>
        </select>
        <select
          value={filters.source}
          onChange={e => setFilters(f => ({ ...f, source: e.target.value }))}
          className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-blue-500"
        >
          <option value="">All Sources</option>
          <option value="devjobs">DevJobs.pro</option>
          <option value="remoteyeah">RemoteYeah</option>
          <option value="remotive">Remotive</option>
          <option value="remoteok">RemoteOK</option>
          <option value="greenhouse">Greenhouse</option>
          <option value="lever">Lever</option>
          <option value="ashby">Ashby</option>
        </select>
        <select
          value={filters.location}
          onChange={e => setFilters(f => ({ ...f, location: e.target.value }))}
          className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-blue-500"
        >
          <option value="">All Locations</option>
          <option value="Remote">🌍 Remote</option>
          <option value="Worldwide">🌐 Worldwide</option>
          <option value="United States">🇺🇸 United States</option>
          <option value="Europe">🇪🇺 Europe</option>
          <option value="United Kingdom">🇬🇧 United Kingdom</option>
          <option value="Germany">🇩🇪 Germany</option>
          <option value="Canada">🇨🇦 Canada</option>
          <option value="Australia">🇦🇺 Australia</option>
          {locations
            .filter(l => !PRESET_LOCATIONS.includes(l))
            .slice(0, 30)
            .map(loc => <option key={loc} value={loc}>{loc}</option>)
          }
        </select>
        {/* Score filter */}
        <select
          value={filters.minScore}
          onChange={e => setFilters(f => ({ ...f, minScore: e.target.value }))}
          className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-blue-500"
        >
          <option value="">All Scores</option>
          <option value="80">⭐ 80+ (Excellent)</option>
          <option value="60">🟢 60+ (Good)</option>
          <option value="40">🟡 40+ (Fair)</option>
          <option value="20">🔵 20+ (Weak)</option>
        </select>
        {hasFilters && (
          <button
            onClick={() => setFilters({ status: '', source: '', search: '', location: '', minScore: '' })}
            className="text-xs text-gray-400 hover:text-white px-2 py-1.5 rounded border border-gray-700"
          >
            ✕ Clear
          </button>
        )}
      </div>

      {error ? (
        <div className="bg-red-900/30 border border-red-700 rounded-lg px-4 py-3 text-red-300 text-sm">
          ⚠️ {error} — <button onClick={load} className="underline hover:text-white">Retry</button>
        </div>
      ) : loading ? (
        <p className="text-gray-500 text-sm">Loading & scoring jobs...</p>
      ) : sorted.length === 0 ? (
        <p className="text-gray-500 text-sm">
          {hasFilters ? 'No jobs match filters. Try clearing them.' : 'No jobs found. Run a scan first.'}
        </p>
      ) : (
        <div className="bg-gray-900 rounded-xl border border-gray-800 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-800 text-gray-400">
              <tr>
                {COLUMNS.map(col => (
                  <th
                    key={col.key}
                    onClick={() => handleSort(col.key)}
                    className="px-4 py-2 text-left cursor-pointer hover:text-white select-none whitespace-nowrap"
                  >
                    {col.label}<SortIcon dir={sort.key === col.key ? sort.dir : null} />
                  </th>
                ))}
                <th className="px-4 py-2 text-left">Actions</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map(job => (
                <tr key={job.id} className="border-t border-gray-800 hover:bg-gray-800/50">
                  <td className="px-4 py-2 whitespace-nowrap">
                    <div className="flex flex-col gap-0.5">
                      <ScoreBadge score={job.match_score} />
                    </div>
                  </td>
                  <td className="px-4 py-2 max-w-xs">
                    <a href={job.url} target="_blank" rel="noreferrer" className="text-blue-400 hover:underline line-clamp-1">
                      {job.title}
                    </a>
                    <ReasonTags reasons={job.match_reasons} />
                  </td>
                  <td className="px-4 py-2 text-gray-300 whitespace-nowrap">{job.company}</td>
                  <td className="px-4 py-2 text-gray-400 whitespace-nowrap max-w-[140px] truncate">{job.location}</td>
                  <td className="px-4 py-2 text-gray-400 whitespace-nowrap">{job.source}</td>
                  <td className="px-4 py-2">
                    <span className={`px-2 py-0.5 rounded text-xs font-medium ${STATUS_COLORS[job.status] || 'bg-gray-800 text-gray-400'}`}>
                      {job.status}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-gray-500 text-xs whitespace-nowrap">
                    {job.scanned_at ? new Date(job.scanned_at).toLocaleDateString() : ''}
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex gap-2">
                      {job.status !== 'applied' && (
                        <button
                          onClick={() => handleApply(job)}
                          disabled={applying === job.id}
                          className="text-xs bg-blue-700 hover:bg-blue-600 disabled:opacity-50 text-white px-2 py-1 rounded"
                        >
                          {applying === job.id ? '...' : 'Apply'}
                        </button>
                      )}
                      {job.status !== 'discarded' && (
                        <button
                          onClick={() => handleDiscard(job)}
                          className="text-xs bg-gray-700 hover:bg-gray-600 text-gray-300 px-2 py-1 rounded"
                        >
                          Discard
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-xs text-gray-600">
        Showing {sorted.length} of {jobs.length} jobs · Sorted by {sort.key} {sort.dir}
        {hasFilters && ' · Filters active'}
      </p>
    </div>
  );
}
