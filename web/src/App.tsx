import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useMatch } from 'react-router-dom';
import Sidebar from './components/Sidebar.tsx';
import AskPanel from './components/AskPanel.tsx';
import { Icon } from './components/ui.tsx';
import Reports from './pages/Reports.tsx';
import Report from './pages/Report.tsx';
import Ask from './pages/Ask.tsx';
import Skills from './pages/Skills.tsx';
import Folders from './pages/Folders.tsx';
import Coaching from './pages/Coaching.tsx';
import Settings from './pages/Settings.tsx';

function Shell() {
  const meetingId = useMatch('/reports/:id/*')?.params.id ?? null;
  const onAskPage = useLocation().pathname.startsWith('/ask');
  const [askOpen, setAskOpen] = useState(() => localStorage.getItem('askOpen') !== '0');
  useEffect(() => { localStorage.setItem('askOpen', askOpen ? '1' : '0'); }, [askOpen]);
  const showAsk = askOpen && !onAskPage;

  return (
    <div className={`app ${showAsk ? 'with-ask' : ''}`}>
      <Sidebar />
      <main className="main">
        <Routes>
          <Route path="/" element={<Navigate to="/reports" replace />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/reports/:id" element={<Report />} />
          <Route path="/reports/:id/:tab" element={<Report />} />
          <Route path="/ask" element={<Ask />} />
          <Route path="/skills" element={<Skills />} />
          <Route path="/folders" element={<Folders />} />
          <Route path="/coaching" element={<Coaching />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/reports" replace />} />
        </Routes>
      </main>
      {showAsk && (
        <aside className="ask-side">
          <AskPanel key={meetingId ?? 'all'} meetingId={meetingId} variant="side" onClose={() => setAskOpen(false)} />
        </aside>
      )}
      {!askOpen && !onAskPage && (
        <button type="button" className="ask-fab" onClick={() => setAskOpen(true)}>
          <Icon name="ask" /> Ask
        </button>
      )}
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Shell />
    </BrowserRouter>
  );
}
