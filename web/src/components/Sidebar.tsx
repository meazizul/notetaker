import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { api, type Status } from '../api.ts';
import { Icon } from './ui.tsx';

const NAV = [
  { to: '/reports', icon: 'reports', label: 'Reports' },
  { to: '/ask', icon: 'ask', label: 'Ask' },
  { to: '/skills', icon: 'skills', label: 'Skills' },
  { to: '/folders', icon: 'folder', label: 'Folders' },
  { to: '/coaching', icon: 'coaching', label: 'Coaching' },
  { to: '/settings', icon: 'settings', label: 'Settings' },
];

function recorderText(status: Status | null): { text: string; tone: string } {
  if (!status) return { text: 'Checking recorder…', tone: 'off' };
  if (!status.recorder.running) return { text: 'Recorder is not running', tone: 'off' };
  if (status.recorder.state === 'recording') return { text: 'Recording a meeting', tone: 'rec' };
  return { text: 'Watching for meetings', tone: 'on' };
}

export default function Sidebar() {
  const [status, setStatus] = useState<Status | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => api.status().then((s) => { if (alive) setStatus(s); }).catch(() => {});
    load();
    const timer = setInterval(load, 5000);
    return () => { alive = false; clearInterval(timer); };
  }, []);
  const recorder = recorderText(status);

  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <svg width="28" height="28" viewBox="0 0 64 64" fill="white"><rect x="12" y="16" width="6" height="32" rx="3" /><rect x="20.5" y="16" width="6" height="14" rx="3" /><rect x="29" y="25" width="6" height="14" rx="3" /><rect x="37.5" y="34" width="6" height="14" rx="3" /><rect x="46" y="16" width="6" height="32" rx="3" /></svg>
        </span>
        Take Your Notes
      </div>
      <nav>
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <Icon name={n.icon} /> {n.label}
          </NavLink>
        ))}
      </nav>
      <div className="sidebar-foot">
        <div className={`recorder ${recorder.tone}`}>
          <span className="dot" /> {recorder.text}
        </div>
        {status && status.queue > 0 && <div className="recorder on"><span className="dot pulse" /> Processing {status.queue} recording{status.queue === 1 ? '' : 's'}</div>}
      </div>
    </aside>
  );
}
