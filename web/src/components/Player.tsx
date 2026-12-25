import { useState, type RefObject } from 'react';
import { api, type Meeting } from '../api.ts';
import { formatTime, speakerColor } from '../format.ts';
import { Avatar, Icon } from './ui.tsx';

const SPEEDS = [1, 1.25, 1.5, 2];

export default function Player({ meeting, audio, time, setTime, seek }: { meeting: Meeting; audio: RefObject<HTMLAudioElement | null>; time: number; setTime: (t: number) => void; seek: (t: number) => void }) {
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [tab, setTab] = useState<'chapters' | 'highlights' | 'speakers'>('chapters');
  const [missing, setMissing] = useState(false);
  const duration = meeting.duration;
  const report = meeting.report;
  const toggle = () => { const a = audio.current; if (!a) return; if (a.paused) void a.play(); else a.pause(); };
  const jump = (delta: number) => { const a = audio.current; if (a) a.currentTime = Math.max(0, Math.min(duration, a.currentTime + delta)); };
  const cycleSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!;
    setSpeed(next);
    if (audio.current) audio.current.playbackRate = next;
  };

  return (
    <div className="player card">
      <audio
        ref={audio}
        src={api.audioUrl(meeting.id)}
        preload="metadata"
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onError={() => setMissing(true)}
      />
      {missing ? (
        <div className="muted small">The recording for this meeting is not available.</div>
      ) : (
        <>
          <input
            className="seek"
            type="range"
            min={0}
            max={duration}
            step={0.1}
            value={Math.min(time, duration)}
            aria-label="Position in recording"
            onChange={(e) => { const t = Number(e.target.value); setTime(t); if (audio.current) audio.current.currentTime = t; }}
            style={{ ['--pos' as string]: `${duration > 0 ? (Math.min(time, duration) / duration) * 100 : 0}%` }}
          />
          <div className="controls">
            <button type="button" className="icon-btn" onClick={() => jump(-10)} title="Back 10 seconds" aria-label="Back 10 seconds"><Icon name="rewind" /></button>
            <button type="button" className="play-btn" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}><Icon name={playing ? 'pause' : 'play'} size={20} /></button>
            <button type="button" className="icon-btn" onClick={() => jump(10)} title="Forward 10 seconds" aria-label="Forward 10 seconds"><Icon name="forward" /></button>
            <span className="clock">{formatTime(time)} / {formatTime(duration)}</span>
            <button type="button" className="speed" onClick={cycleSpeed} title="Playback speed">{speed}x</button>
          </div>
        </>
      )}

      <div className="pill-tabs">
        {(['chapters', 'highlights', 'speakers'] as const).map((t) => (
          <button key={t} type="button" className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{t[0]!.toUpperCase() + t.slice(1)}</button>
        ))}
      </div>

      <div className="player-list">
        {tab === 'chapters' && (report?.chapters.length ? report.chapters.map((c) => (
          <button key={c.start} type="button" className={`list-item ${time >= c.start && time < c.end ? 'current' : ''}`} onClick={() => seek(c.start)}>
            <span className="time">{formatTime(c.start)}</span>
            <span><strong>{c.title}</strong><small>{c.summary}</small></span>
          </button>
        )) : <div className="muted small">No chapters.</div>)}
        {tab === 'highlights' && (report?.highlights.length ? report.highlights.map((h) => (
          <button key={`${h.at}-${h.text}`} type="button" className="list-item" onClick={() => seek(h.at)}>
            <span className="time">{formatTime(h.at)}</span>
            <span>{h.text}</span>
          </button>
        )) : <div className="muted small">No highlights.</div>)}
        {tab === 'speakers' && meeting.speakers.map((s, i) => {
          const m = meeting.metrics?.speakers.find((x) => x.key === s.key);
          return (
            <div key={s.key} className="list-item static">
              <Avatar name={s.name} color={speakerColor(i)} />
              <span>
                <strong>{s.name}{s.isOwner ? ' (you)' : ''}</strong>
                <small>{m ? `${Math.round(m.share * 100)}% of talk time · ${formatTime(m.talkSeconds)}` : 'Did not speak'}</small>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
