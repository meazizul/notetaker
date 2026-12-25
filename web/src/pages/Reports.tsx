import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, type Folder, type MeetingSummary } from '../api.ts';
import { formatDate, formatTimeRange, sourceLabel, SOURCES, STATUS_LABELS, weekOf } from '../format.ts';
import { ConfirmDialog, Empty, ErrorNote, Icon, Menu, ScorePill, Spinner } from '../components/ui.tsx';

const RANGES: Record<string, { label: string; days: number | null }> = {
  any: { label: 'Anytime', days: null },
  week: { label: 'Last 7 days', days: 7 },
  month: { label: 'Last 30 days', days: 30 },
  year: { label: 'Last 12 months', days: 365 },
};

function SourceBadge({ source }: { source: string }) {
  return (
    <span className={`source-badge ${source}`} title={sourceLabel(source)}>
      <Icon name={source === 'upload' ? 'upload' : source === 'manual' || source === 'meeting' ? 'mic' : 'video'} size={18} />
    </span>
  );
}

function FolderCell({ meeting, folders, onChange }: { meeting: MeetingSummary; folders: Folder[]; onChange: (ids: string[]) => void }) {
  const chosen = folders.filter((f) => meeting.folderIds.includes(f.id));
  return (
    <div className="folder-cell">
      {chosen.map((f) => <span key={f.id} className="chip"><Icon name="folder" size={13} /> {f.name}</span>)}
      <Menu className="chip-btn" label={<><Icon name="plus" size={13} /> {chosen.length ? 'Edit' : 'Add to folder'}</>}>
        {() => (folders.length === 0 ? (
          <div className="menu-note">No folders yet. <Link to="/folders">Create one</Link></div>
        ) : (
          folders.map((f) => {
            const on = meeting.folderIds.includes(f.id);
            return (
              <label key={f.id} className="menu-check">
                <input type="checkbox" checked={on} onChange={() => onChange(on ? meeting.folderIds.filter((id) => id !== f.id) : [...meeting.folderIds, f.id])} />
                {f.name}
              </label>
            );
          })
        ))}
      </Menu>
    </div>
  );
}

export default function Reports() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const tab = params.get('tab') === 'incomplete' ? 'incomplete' : 'reports';
  const folder = params.get('folder') ?? '';
  const [q, setQ] = useState('');
  const [range, setRange] = useState('any');
  const [source, setSource] = useState('');
  const [meetings, setMeetings] = useState<MeetingSummary[] | null>(null);
  const [incomplete, setIncomplete] = useState<MeetingSummary[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [toDelete, setToDelete] = useState<MeetingSummary | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const days = RANGES[range]!.days;
      const from = days ? new Date(Date.now() - days * 86_400_000).toISOString() : undefined;
      const [ready, pending, allFolders] = await Promise.all([
        api.meetings({ tab: 'reports', q, from, source, folder }),
        api.meetings({ tab: 'incomplete' }),
        api.folders(),
      ]);
      setMeetings(ready);
      setIncomplete(pending);
      setFolders(allFolders);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load reports.');
    }
  }, [q, range, source, folder]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [load]);

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };

  async function upload(file: File) {
    setUploading(true);
    try {
      await api.upload(file);
      setParam('tab', 'incomplete');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The upload failed.');
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  const weeks = useMemo(() => {
    const groups: { key: string; label: string; items: MeetingSummary[] }[] = [];
    for (const m of meetings ?? []) {
      const w = weekOf(m.startedAt);
      const last = groups[groups.length - 1];
      if (last && last.key === w.key) last.items.push(m); else groups.push({ ...w, items: [m] });
    }
    return groups;
  }, [meetings]);

  const filtered = Boolean(q || source || folder || range !== 'any');

  return (
    <div className="page">
      <header className="page-head">
        <h1>Reports</h1>
        <div className="head-actions">
          <input ref={fileInput} type="file" hidden accept=".wav,.mp3,.m4a,.mp4,.ogg,.flac,.webm,audio/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
          <button type="button" className="btn primary" disabled={uploading} onClick={() => fileInput.current?.click()}>
            {uploading ? <Spinner /> : <Icon name="upload" size={16} />} {uploading ? 'Uploading…' : 'Upload'}
          </button>
        </div>
      </header>

      <div className="tabs">
        <button type="button" className={tab === 'reports' ? 'tab active' : 'tab'} onClick={() => setParam('tab', '')}>Reports</button>
        <button type="button" className={tab === 'incomplete' ? 'tab active' : 'tab'} onClick={() => setParam('tab', 'incomplete')}>
          Incomplete {incomplete.length > 0 && <span className="count">{incomplete.length}</span>}
        </button>
      </div>

      <ErrorNote error={error} />

      {tab === 'reports' ? (
        <>
          <div className="filters">
            <label className="search">
              <Icon name="search" size={16} />
              <input type="search" placeholder="Filter by report title…" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            <select value={range} onChange={(e) => setRange(e.target.value)} aria-label="Date range">
              {Object.entries(RANGES).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}
            </select>
            <select value={source} onChange={(e) => setSource(e.target.value)} aria-label="Source">
              <option value="">All sources</option>
              {Object.entries(SOURCES).filter(([key]) => key !== 'meeting').map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <select value={folder} onChange={(e) => setParam('folder', e.target.value)} aria-label="Folder">
              <option value="">All folders</option>
              {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </div>

          {meetings === null ? (
            <div className="loading"><Spinner /></div>
          ) : meetings.length === 0 ? (
            filtered ? (
              <Empty title="No reports match these filters" />
            ) : (
              <Empty title="No reports yet">Join a call in Zoom, Google Meet, Teams or another meeting app while the recorder is running, or upload a recording. Reports appear here a few minutes after a meeting ends.</Empty>
            )
          ) : (
            <div className="table">
              <div className="row head">
                <span>Source</span><span>Report</span><span>Date &amp; time</span><span>Folders</span><span />
              </div>
              {weeks.map((w) => (
                <div key={w.key}>
                  <div className="week">{w.label}</div>
                  {w.items.map((m) => (
                    <div key={m.id} className="row clickable" onClick={() => navigate(`/reports/${m.id}`)}>
                      <SourceBadge source={m.source} />
                      <div className="report-cell">
                        <Link to={`/reports/${m.id}`} className="report-title" onClick={(e) => e.stopPropagation()}>{m.title}</Link>
                        <div className="report-sub">
                          <span title={m.speakers.map((s) => s.name).join(', ')}><Icon name="users" size={14} /> {m.speakers.length}</span>
                          {m.score !== null && <ScorePill score={m.score} />}
                          <span className="people">{m.speakers.map((s) => s.name).join(', ')}</span>
                        </div>
                      </div>
                      <div className="date-cell">
                        <div>{formatDate(m.startedAt)}</div>
                        <div className="muted">{formatTimeRange(m.startedAt, m.duration)}</div>
                      </div>
                      <div onClick={(e) => e.stopPropagation()}>
                        <FolderCell meeting={m} folders={folders} onChange={(ids) => void api.setFolders(m.id, ids).then(load)} />
                      </div>
                      <div onClick={(e) => e.stopPropagation()}>
                        <Menu className="icon-btn" align="right" label={<Icon name="more" />}>
                          {(close) => (
                            <>
                              <a className="menu-item" href={api.exportUrl(m.id, 'md')} onClick={close}><Icon name="download" size={15} /> Download report</a>
                              <button type="button" className="menu-item danger" onClick={() => { close(); setToDelete(m); }}><Icon name="trash" size={15} /> Delete</button>
                            </>
                          )}
                        </Menu>
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </>
      ) : incomplete.length === 0 ? (
        <Empty title="Nothing is waiting">Recordings that are still being processed, or that could not be finished, show up here.</Empty>
      ) : (
        <div className="table">
          <div className="row head incomplete">
            <span>Source</span><span>Recording</span><span>Date &amp; time</span><span>Status</span><span />
          </div>
          {incomplete.map((m) => (
            <div key={m.id} className="row incomplete">
              <SourceBadge source={m.source} />
              <div className="report-cell">
                <Link to={`/reports/${m.id}`} className="report-title">{m.title}</Link>
              </div>
              <div className="date-cell">
                <div>{formatDate(m.startedAt)}</div>
              </div>
              <div className="status-cell">
                {m.status === 'failed' ? (
                  <><span className="status failed"><Icon name="alert" size={14} /> {STATUS_LABELS.failed}</span><div className="muted small">{m.error}</div></>
                ) : (
                  <span className="status busy"><Spinner /> {STATUS_LABELS[m.status]}</span>
                )}
              </div>
              <div className="row-actions">
                {m.status === 'failed' && <button type="button" className="btn small" onClick={() => void api.retry(m.id).then(load)}><Icon name="retry" size={14} /> Retry</button>}
                <button type="button" className="icon-btn" title="Delete" aria-label="Delete" onClick={() => setToDelete(m)}><Icon name="trash" size={16} /></button>
              </div>
            </div>
          ))}
        </div>
      )}

      {toDelete && (
        <ConfirmDialog
          title="Delete this report?"
          message={`"${toDelete.title}" will be removed along with its recording, transcript and chats. This cannot be undone.`}
          confirmLabel="Delete"
          onCancel={() => setToDelete(null)}
          onConfirm={() => { const id = toDelete.id; setToDelete(null); void api.deleteMeeting(id).then(load).catch((e: Error) => setError(e.message)); }}
        />
      )}
    </div>
  );
}
