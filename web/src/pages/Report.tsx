import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate, useParams } from 'react-router-dom';
import { api, type Meeting, type Template } from '../api.ts';
import { formatDate, formatTimeRange, sourceLabel, STATUS_LABELS } from '../format.ts';
import Player from '../components/Player.tsx';
import { ConfirmDialog, Empty, ErrorNote, Icon, Menu, Spinner } from '../components/ui.tsx';
import Recap from './Recap.tsx';
import Transcript from './Transcript.tsx';
import DeepDive from './DeepDive.tsx';

function Title({ meeting, reload }: { meeting: Meeting; reload: () => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(meeting.title);
  useEffect(() => { setValue(meeting.title); }, [meeting.title]);
  const save = async () => {
    setEditing(false);
    if (value.trim() && value.trim() !== meeting.title) { await api.patchMeeting(meeting.id, { title: value.trim() }); reload(); } else setValue(meeting.title);
  };
  if (editing) {
    return (
      <input
        className="title-input"
        value={value}
        autoFocus
        aria-label="Report title"
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => void save()}
        onKeyDown={(e) => { if (e.key === 'Enter') void save(); if (e.key === 'Escape') { setValue(meeting.title); setEditing(false); } }}
      />
    );
  }
  return <h1 className="editable" title="Click to rename" onClick={() => setEditing(true)}>{meeting.title}</h1>;
}

export default function Report() {
  const { id = '', tab = 'recap' } = useParams();
  const navigate = useNavigate();
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmTranscribe, setConfirmTranscribe] = useState(false);
  const [time, setTime] = useState(0);
  const audio = useRef<HTMLAudioElement>(null);

  const load = useCallback(async () => {
    try {
      setMeeting(await api.meeting(id));
      setError(null);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Could not load this report.';
      if (/not found/i.test(message)) setNotFound(true); else setError(message);
    }
  }, [id]);

  useEffect(() => { setMeeting(null); setNotFound(false); setTime(0); void load(); }, [load]);

  const busy = meeting !== null && meeting.status !== 'ready' && meeting.status !== 'failed';
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => void load(), 3000);
    return () => clearInterval(timer);
  }, [busy, load]);

  const seek = useCallback((t: number) => {
    const a = audio.current;
    if (!a) return;
    a.currentTime = t;
    setTime(t);
    void a.play().catch(() => {});
  }, []);

  if (notFound) return <div className="page"><Empty title="This report does not exist">It may have been deleted. <Link to="/reports">Back to reports</Link></Empty></div>;
  if (!meeting) return <div className="page"><ErrorNote error={error} />{!error && <div className="loading"><Spinner /></div>}</div>;

  const act = (fn: () => Promise<unknown>) => { void fn().then(load).catch((e: Error) => setError(e.message)); };
  const people = meeting.speakers.map((s) => s.name).join(', ');

  return (
    <div className="page report">
      <header className="report-head">
        <div className="report-title-row">
          <Link to="/reports" className="icon-btn" aria-label="Back to reports"><Icon name="back" /></Link>
          <Title meeting={meeting} reload={() => void load()} />
          <div className="head-actions">
            {meeting.report && (
              <label className="template">
                <span>Template</span>
                <select value={meeting.template} disabled={busy} onChange={(e) => act(() => api.regenerate(meeting.id, e.target.value as Template))}>
                  <option value="recap">Meeting recap</option>
                  <option value="interview">Interview</option>
                </select>
              </label>
            )}
            <Menu label={<><Icon name="download" size={16} /> Download</>} align="right">
              {(close) => (
                <>
                  <a className="menu-item" href={api.exportUrl(meeting.id, 'md')} onClick={close}>Report (Markdown)</a>
                  <a className="menu-item" href={api.exportUrl(meeting.id, 'txt')} onClick={close}>Transcript (text)</a>
                  <button type="button" className="menu-item" onClick={() => { close(); window.print(); }}>Print or save as PDF</button>
                </>
              )}
            </Menu>
            <Menu className="icon-btn" align="right" label={<Icon name="more" />}>
              {(close) => (
                <>
                  {meeting.segments.length > 0 && <button type="button" className="menu-item" onClick={() => { close(); act(() => api.regenerate(meeting.id, meeting.template)); }}><Icon name="retry" size={15} /> Write the report again</button>}
                  <button type="button" className="menu-item" onClick={() => { close(); setConfirmTranscribe(true); }}><Icon name="retry" size={15} /> Transcribe again</button>
                  <button type="button" className="menu-item danger" onClick={() => { close(); setConfirmDelete(true); }}><Icon name="trash" size={15} /> Delete report</button>
                </>
              )}
            </Menu>
          </div>
        </div>
        <div className="report-meta">
          <span><Icon name="calendar" size={14} /> {formatDate(meeting.startedAt)}</span>
          {meeting.duration > 0 && <span><Icon name="clock" size={14} /> {formatTimeRange(meeting.startedAt, meeting.duration)}</span>}
          <span><Icon name={meeting.source === 'upload' ? 'upload' : 'video'} size={14} /> {sourceLabel(meeting.source)}</span>
          {people && <span><Icon name="users" size={14} /> {people}</span>}
        </div>
      </header>

      <ErrorNote error={error} />
      {meeting.warnings.map((w) => <div key={w} className="note warn"><Icon name="alert" size={16} /> {w}</div>)}
      {busy && meeting.report && <div className="note info"><Spinner /> Updating this report: {STATUS_LABELS[meeting.status]!.toLowerCase()}…</div>}
      {meeting.status === 'failed' && (
        <div className="note error">
          <Icon name="alert" size={16} /> <span>This recording could not be finished. {meeting.error}</span>
          <button type="button" className="btn small" onClick={() => act(() => api.retry(meeting.id))}><Icon name="retry" size={14} /> Try again</button>
        </div>
      )}

      {!meeting.report ? (
        busy ? (
          <div className="processing card">
            <Spinner />
            <h3>{STATUS_LABELS[meeting.status]}…</h3>
            <p className="muted">This usually takes a few minutes. You can leave this page; the report will appear when it is ready.</p>
          </div>
        ) : meeting.segments.length > 0 ? (
          <Transcript meeting={meeting} time={time} seek={seek} reload={() => void load()} />
        ) : null
      ) : (
        <>
          <div className="tabs">
            <NavLink end to={`/reports/${id}`} className={({ isActive }) => (isActive ? 'tab active' : 'tab')}>Recap</NavLink>
            <NavLink to={`/reports/${id}/transcript`} className={({ isActive }) => (isActive ? 'tab active' : 'tab')}>Transcript</NavLink>
            <NavLink to={`/reports/${id}/deep-dive`} className={({ isActive }) => (isActive ? 'tab active' : 'tab')}>Deep Dive</NavLink>
          </div>
          <div className="report-body">
            <div className="report-main">
              {tab === 'transcript' ? <Transcript meeting={meeting} time={time} seek={seek} reload={() => void load()} />
                : tab === 'deep-dive' ? <DeepDive meeting={meeting} seek={seek} />
                : <Recap meeting={meeting} seek={seek} reload={() => void load()} />}
            </div>
            <div className="report-side">
              <Player meeting={meeting} audio={audio} time={time} setTime={setTime} seek={seek} />
            </div>
          </div>
        </>
      )}

      {confirmTranscribe && (
        <ConfirmDialog
          title="Transcribe this recording again?"
          message="The current transcript and report are replaced with new ones made from the saved audio, using the spoken language chosen in Settings. Use this when the words came out wrong, for example in the wrong language. It takes a few minutes."
          confirmLabel="Transcribe again"
          onCancel={() => setConfirmTranscribe(false)}
          onConfirm={() => { setConfirmTranscribe(false); act(() => api.retranscribe(meeting.id)); }}
        />
      )}
      {confirmDelete && (
        <ConfirmDialog
          title="Delete this report?"
          message={`"${meeting.title}" will be removed along with its recording, transcript and chats. This cannot be undone.`}
          confirmLabel="Delete"
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => { setConfirmDelete(false); void api.deleteMeeting(meeting.id).then(() => navigate('/reports')).catch((e: Error) => setError(e.message)); }}
        />
      )}
    </div>
  );
}
