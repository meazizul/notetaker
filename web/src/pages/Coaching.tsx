import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type Coaching as CoachingData } from '../api.ts';
import { formatDate, formatTime } from '../format.ts';
import { PaceTrack, Sparkline } from '../components/charts.tsx';
import { Empty, ErrorNote, Spinner } from '../components/ui.tsx';

const RANGES: Record<string, { label: string; days: number | null }> = {
  month: { label: 'Last 30 days', days: 30 },
  quarter: { label: 'Last 90 days', days: 90 },
  all: { label: 'All time', days: null },
};

export default function Coaching() {
  const [range, setRange] = useState('month');
  const [data, setData] = useState<CoachingData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const days = RANGES[range]!.days;
    setData(null);
    api.coaching(days ? new Date(Date.now() - days * 86_400_000).toISOString() : undefined).then(setData).catch((e: Error) => setError(e.message));
  }, [range]);

  const oldestFirst = data ? [...data.meetings].reverse() : [];
  const a = data?.averages;
  const inZone = a ? a.wpm >= 130 && a.wpm <= 175 : true;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Coaching</h1>
          <p className="muted">How you speak in your meetings, measured from your own microphone track.</p>
        </div>
        <select value={range} onChange={(e) => setRange(e.target.value)} aria-label="Date range">
          {Object.entries(RANGES).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}
        </select>
      </header>
      <ErrorNote error={error} />

      {!data || !a ? (!error && <div className="loading"><Spinner /></div>) : data.meetings.length === 0 ? (
        <Empty title="Nothing to report on yet">Coaching appears once you have recorded meetings in this period where you spoke.</Empty>
      ) : (
        <>
          <div className="coach-cards">
            <div className="card coach">
              <span className="score-label">Talking pace</span>
              <div className="coach-value">{a.wpm} <small>words / min</small></div>
              <PaceTrack wpm={a.wpm} />
              <p className="fine">{a.wpm === 0 ? 'Not enough speech to measure.' : inZone ? 'Inside the 130-175 target zone.' : a.wpm > 175 ? 'Faster than the 130-175 target zone.' : 'Slower than the 130-175 target zone.'}</p>
              <Sparkline values={oldestFirst.map((m) => m.wpm)} />
            </div>
            <div className="card coach">
              <span className="score-label">Filler words</span>
              <div className="coach-value">{a.fillerRate} <small>per 100 words</small></div>
              <p className="fine">Words like "um", "uh", "you know" and "I mean".</p>
              <Sparkline values={oldestFirst.map((m) => m.fillerRate)} color="#b45309" />
            </div>
            <div className="card coach">
              <span className="score-label">Questions asked</span>
              <div className="coach-value">{a.questionsPerMeeting} <small>per meeting</small></div>
              <p className="fine">How often you asked something rather than told.</p>
              <Sparkline values={oldestFirst.map((m) => m.questions)} color="#4338ca" />
            </div>
            <div className="card coach">
              <span className="score-label">Your share of talk time</span>
              <div className="coach-value">{Math.round(a.talkShare * 100)}<small>%</small></div>
              <p className="fine">In an interview, the candidate should usually do most of the talking.</p>
              <Sparkline values={oldestFirst.map((m) => m.talkShare * 100)} color="#0369a1" />
            </div>
          </div>

          <h2 className="group-title">Meetings</h2>
          <div className="table">
            <div className="row head coaching"><span>Meeting</span><span>Date</span><span>Talk time</span><span>Pace</span><span>Fillers / 100</span><span>Questions</span><span>Talk share</span></div>
            {data.meetings.map((m) => (
              <div key={m.id} className="row coaching">
                <Link to={`/reports/${m.id}/deep-dive`} className="report-title">{m.title}</Link>
                <span className="muted">{formatDate(m.startedAt)}</span>
                <span>{formatTime(m.talkSeconds)}</span>
                <span className={m.wpm > 0 && (m.wpm < 130 || m.wpm > 175) ? 'off' : ''}>{m.wpm || '-'}</span>
                <span>{m.fillerRate}</span>
                <span>{m.questions}</span>
                <span>{Math.round(m.talkShare * 100)}%</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
