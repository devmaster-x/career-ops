import React from 'react';
import { Routes, Route, NavLink } from 'react-router-dom';
import Dashboard from './pages/Dashboard.jsx';
import Jobs from './pages/Jobs.jsx';
import Apply from './pages/Apply.jsx';
import Applications from './pages/Applications.jsx';
import Settings from './pages/Settings.jsx';
import ResumeTailor from './pages/ResumeTailor.jsx';

const nav = [
  { to: '/',             label: '📊 Dashboard'   },
  { to: '/jobs',         label: '💼 Jobs'         },
  { to: '/apply',        label: '🚀 Apply'        },
  { to: '/resume',       label: '📝 Resume'       },
  { to: '/applications', label: '📋 Applications' },
  { to: '/settings',     label: '⚙️ Settings'     },
];

export default function App() {
  return (
    <div className="flex min-h-screen">
      <aside className="w-56 bg-gray-900 border-r border-gray-800 flex flex-col py-6 px-3 gap-1 shrink-0">
        <div className="text-blue-400 font-bold text-lg px-3 mb-6">Career-Ops</div>
        {nav.map(({ to, label }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              `px-3 py-2 rounded-lg text-sm transition-colors ${
                isActive ? 'bg-blue-600 text-white' : 'text-gray-400 hover:bg-gray-800 hover:text-white'
              }`
            }
          >
            {label}
          </NavLink>
        ))}
      </aside>
      <main className="flex-1 overflow-auto p-6">
        <Routes>
          <Route path="/"             element={<Dashboard />} />
          <Route path="/jobs"         element={<Jobs />} />
          <Route path="/apply"        element={<Apply />} />
          <Route path="/resume"       element={<ResumeTailor />} />
          <Route path="/applications" element={<Applications />} />
          <Route path="/settings"     element={<Settings />} />
        </Routes>
      </main>
    </div>
  );
}
