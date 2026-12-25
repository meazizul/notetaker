import { useMemo, useState, type ReactNode } from 'react';
import { api, type Meeting } from '../api.ts';
import { formatTime, speakerColor } from '../format.ts';
import { Empty, Icon } from '../components/ui.tsx';

function highlight(text: string, query: string): ReactNode {
  if (!query) return text;
  const parts = text.split(new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'));
  return parts.map((p, i) => (i % 2 === 1 ? <mark key={i}>{p}</mark> : p));
}

function SpeakerName({ meetingId, speakerKey, name, color, reload }: { meetingId: string; speakerKey: string; name: string; color: string; reload: () => void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  const save = async () => {
    setEditing(false);
    if (value.trim() && value.trim() !== name) { await api.renameSpeaker(meetingId, speakerKey, value.trim()); reload(); } else setValue(name);
  };
  if (editing) {
    return (
      <input
        className="speaker-input"
        value={value}
        autoFocus
        aria-label="Speaker name"
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => void save()}
        onKeyDown={(e) => { if (e.key === 'Enter') void save(); if (e.key === 'Escape') { setValue(name); setEditing(false); } }}
      />
    );
  }
  return (
    <button type="button" className="speaker-name" style={{ color }} title="Rename this speaker" onClick={() => setEditing(true)}>
      {name} <Icon name="edit" size={12} />
    </button>
  );
}

export default function Transcript({ meeting, time, seek, reload }: { meeting: Meeting; time: number; seek: (t: number) => void; reload: () => void }) {
  const [query, setQuery] = useState('');
  const q = query.trim();
  const speakers = useMemo(() => new Map(meeting.speakers.map((s, i) => [s.key, { name: s.name, color: speakerColor(i) }])), [meeting.speakers]);
  const shown = useMemo(() => (q ? meeting.segments.filter((s) => s.text.toLowerCase().includes(q.toLowerCase())) : meeting.segments), [meeting.segments, q]);
  const chapters = meeting.report?.chapters ?? [];
  const chapterAt = useMemo(() => {
    const map = new Map<number, string>();
    if (chapters.length < 2) return map;
    for (const c of chapters) {
      const first = meeting.segments.find((s) => s.start >= c.start - 0.5);
      if (first && !map.has(first.idx)) map.set(first.idx, c.title);
    }
    return map;
  }, [chapters, meeting.segments]);

  return (
    <div className="transcript">
      <div className="transcript-tools">
        <label className="search">
          <Icon name="search" size={16} />
          <input type="search" placeholder="Search transcript…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        {q && <span className="muted small">{shown.length} matching line{shown.length === 1 ? '' : 's'}</span>}
        <a className="btn small" href={api.exportUrl(meeting.id, 'txt')}><Icon name="download" size={14} /> Transcript</a>
      </div>
      {shown.length === 0 ? <Empty title="No lines match your search" /> : shown.map((s) => {
        const speaker = speakers.get(s.speaker) ?? { name: s.speaker, color: 'var(--muted)' };
        const current = time >= s.start && time < s.end;
        return (
          <div key={s.idx}>
            {!q && chapterAt.has(s.idx) && <h3 className="chapter-head">{chapterAt.get(s.idx)}</h3>}
            <div className={`line ${current ? 'current' : ''}`}>
              <button type="button" className="time-chip" onClick={() => seek(s.start)} title="Play from here">{formatTime(s.start)}</button>
              <div>
                <SpeakerName meetingId={meeting.id} speakerKey={s.speaker} name={speaker.name} color={speaker.color} reload={reload} />
                <p onClick={() => seek(s.start)}>{highlight(s.text, q)}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
