import React, { useEffect, useState } from 'react';
import { api } from '../api.js';

const STATUS_COLORS = {
  submitted: 'bg-green-900 text-green-300',
  filled: 'bg-yellow-900 text-yellow-300',
  failed: 'bg-red-900 text-red-300',
  pending: 'bg-blue-900 text-blue-300',
};

export default function Applications() {
  const [apps, setApps] = useState([]);

  useEffect(() => {
    api.getApplications().then(setApps).catch(() => {});
  }, []);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Applications <span className="text-gray-500 text-base font-normal">({apps.length})</span></h1>

      {apps.length === 0 ? (
        <p className="text-gray-500 text-sm">No applications yet. Go to Apply to submit your first one.</p>
      ) : (
        <div className="bg-gray-900 rounded-xl border border-gray-800 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-800 text-gray-400">
              <tr>
                <th className="px-4 py-2 text-left">Job</th>
                <th className="px-4 py-2 text-left">Company</th>
                <th className="px-4 py-2 text-left">Status</th>
                <th className="px-4 py-2 text-left">Applied At</th>
                <th className="px-4 py-2 text-left">Error</th>
              </tr>
            </thead>
            <tbody>
              {apps.map(app => (
                <tr key={app.id} className="border-t border-gray-800 hover:bg-gray-800/50">
                  <td className="px-4 py-2 text-gray-300">{app.title || app.job_id}</td>
                  <td className="px-4 py-2 text-gray-400">{app.company || '—'}</td>
                  <td className="px-4 py-2">
                    <span className={`px-2 py-0.5 rounded text-xs font-medium ${STATUS_COLORS[app.status] || 'bg-gray-800 text-gray-400'}`}>
                      {app.status}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-gray-500 text-xs">
                    {app.applied_at ? new Date(app.applied_at).toLocaleString() : ''}
                  </td>
                  <td className="px-4 py-2 text-red-400 text-xs">{app.error || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
