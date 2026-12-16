import React, { useEffect, useState } from 'react';
import { api } from '../api.js';

function StatCard({ label, value, color = 'blue' }) {
  const colors = {
    blue: 'bg-blue-900 border-blue-700 text-blue-300',
    green: 'bg-green-900 border-green-700 text-green-300',
    yellow: 'bg-yellow-900 border-yellow-700 text-yellow-300',
    red: 'bg-red-900 border-red-700 text-red-300',
  };
  return (
    <div className={`rounded-xl border p-5 ${colors[color]}`}>
      <div className="text-3xl font-bold text-white">{value ?? '—'}</div>
      <div className="text-sm mt-1">{label}</div>
    </div>
  );
}

export default function Dashboard() {
  const [stats, setStats] = useState(null);
  const [history, setHistory] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [scanMsg, setScanMsg] = useState('');

  useEffect(() => {
    api.getStats().then(setStats).catch(() => {});
    api.getScanHistory().then(setHistory).catch(() => {});
  }, []);

  async function handleScan() {
    setScanning(true);
    setScanMsg('');
    try {
      const r = await api.scanJobs();
      setScanMsg(`✅ Scan complete: ${r.jobs_new} new jobs found (${r.jobs_found} total)`);
      api.getStats().then(setStats);
      api.getScanHistory().then(setHistory);
    } catch (e) {
      setScanMsg(`❌ Scan failed: ${e.message}`);
    } finally {
      setScanning(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Dashboard</h1>
        <div className="flex gap-3">
          <button
            onClick={handleScan}
            disabled={scanning}
            className="bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors"
          >
            {scanning ? '⏳ Scanning...' : '🔍 Scan Now'}
          </button>
          <button
            onClick={api.exportExcel}
            className="bg-green-700 hover:bg-green-600 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors"
          >
            📥 Export Excel
          </button>
        </div>
      </div>

      {scanMsg && (
        <div className="bg-gray-800 border border-gray-700 rounded-lg px-4 py-3 text-sm">{scanMsg}</div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard label="Total Jobs"  value={stats?.total}    color="blue"   />
        <StatCard label="New Today"   value={stats?.newToday} color="green"  />
        <StatCard label="Applied"     value={stats?.applied}  color="yellow" />
        <StatCard label="Discarded"   value={stats?.byStatus?.discarded || 0} color="red" />
      </div>

      <div>
        <h2 className="text-lg font-semibold mb-3">Recent Scans</h2>
        {history.length === 0 ? (
          <p className="text-gray-500 text-sm">No scans yet. Click "Scan Now" to start.</p>
        ) : (
          <div className="bg-gray-900 rounded-xl border border-gray-800 overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-gray-800 text-gray-400">
                <tr>
                  <th className="px-4 py-2 text-left">Time</th>
                  <th className="px-4 py-2 text-left">Source</th>
                  <th className="px-4 py-2 text-right">Found</th>
                  <th className="px-4 py-2 text-right">New</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h, i) => (
                  <tr key={i} className="border-t border-gray-800">
                    <td className="px-4 py-2 text-gray-400">{new Date(h.scanned_at).toLocaleString()}</td>
                    <td className="px-4 py-2">{h.source}</td>
                    <td className="px-4 py-2 text-right">{h.jobs_found}</td>
                    <td className="px-4 py-2 text-right text-green-400">{h.jobs_new}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
