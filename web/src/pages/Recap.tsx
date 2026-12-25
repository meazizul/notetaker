import { useEffect, useState } from 'react';
import { api, type Meeting } from '../api.ts';
import { formatTime, scoreLabel } from '../format.ts';
import { Sparkline } from '../components/charts.tsx';
import { CopyButton, Icon } from '../components/ui.tsx';

function ScoreCard({ label, score, values, hint }: { label: string; score: number; values: number[]; hint: string }) {
  const { text, tone } = scoreLabel(score);
  return (
    <div className="score-card" title={hint}>
      <div>
        <div className="score-label">{label}</div>
        <div className="score-value">{score} <span className={`tag ${tone}`}>{text}</span></div>
      </div>
      <Sparkline values={values} />
    </div>
  );
}

function TimeChip({ at, seek }: { at: number | null; seek: (t: number) => void }) {
  if (at === null) return <span className="time-chip none">-</span>;
  return <button type="button" className="time-chip" onClick={() => seek(at)} title="Play from here">{formatTime(at)}</button>;
}

export default function Recap({ meeting, seek, reload }: { meeting: Meeting; seek: (t: number) => void; reload: () => void }) {
  const report = meeting.report!;
  const metrics = meeting.metrics;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(report.summary);
  const [notes, setNotes] = useState(meeting.notes);
  const [notesState, setNotesState] = useState<'idle' | 'saving' | 'saved'>('idle');
  useEffect(() => { setDraft(report.summary); }, [report.summary]);
  useEffect(() => { setNotes(meeting.notes); }, [meeting.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveSummary = async () => { await api.patchMeeting(meeting.id, { summary: draft }); setEditing(false); reload(); };
  const saveNotes = async () => {
    if (notes === meeting.notes) return;
    setNotesState('saving');
    await api.patchMeeting(meeting.id, { notes });
    setNotesState('saved');
    reload();
  };

  const timeline = metrics?.timeline ?? [];
  const tone = timeline.map((p) => p.sentiment ?? 50);
  const activity = timeline.map((p) => Math.min(60, Object.values(p.talk).reduce((a, b) => a + b, 0)) / 0.6);
  const overall = timeline.map((_, i) => (tone[i]! + activity[i]!) / 2);

  return (
    <div className="recap">
      {metrics && (
        <>
          <div className="score-row">
            <ScoreCard label="Report score" score={metrics.scores.report} values={overall} hint="The average of engagement and sentiment." />
            <ScoreCard label="Engagement" score={metrics.scores.engagement} values={activity} hint="How balanced and back-and-forth the conversation was." />
            <ScoreCard label="Sentiment" score={metrics.scores.sentiment} values={tone} hint="How positive the tone of the conversation was." />
          </div>
          <p className="fine">Scores are estimates worked out from the audio and the words, not from video.</p>
        </>
      )}

      <section>
        <div className="section-head">
          <h2>Summary</h2>
          <div className="section-tools">
            {!editing && <button type="button" className="icon-btn" title="Edit summary" aria-label="Edit summary" onClick={() => setEditing(true)}><Icon name="edit" size={16} /></button>}
            <CopyButton text={report.summary} label="Copy summary" />
          </div>
        </div>
        {editing ? (
          <div className="edit-box">
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={8} autoFocus />
            <div className="edit-actions">
              <button type="button" className="btn" onClick={() => { setDraft(report.summary); setEditing(false); }}>Cancel</button>
              <button type="button" className="btn primary" disabled={!draft.trim()} onClick={() => void saveSummary()}>Save</button>
            </div>
          </div>
        ) : (
          report.summary.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)
        )}
      </section>

      <section>
        <div className="section-head">
          <h2>Action items</h2>
          <CopyButton text={report.actionItems.map((a) => `- ${a.text}`).join('\n')} label="Copy action items" />
        </div>
        {report.actionItems.length === 0 ? <p className="muted">No action items came out of this meeting.</p> : (
          <ul className="timed-list">
            {report.actionItems.map((a, i) => (
              <li key={i}><TimeChip at={a.at} seek={seek} /><span>{a.owner && a.text.startsWith(a.owner) ? <><strong>{a.owner}</strong>{a.text.slice(a.owner.length)}</> : a.text}</span></li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <div className="section-head">
          <h2>Key discussion points</h2>
          <CopyButton text={report.keyPoints.map((k) => `${k.title}\n${k.text}`).join('\n\n')} label="Copy key points" />
        </div>
        <ul className="timed-list">
          {report.keyPoints.map((k, i) => (
            <li key={i}><TimeChip at={k.at} seek={seek} /><span><strong className="block">{k.title}</strong>{k.text}</span></li>
          ))}
        </ul>
      </section>

      {report.interview && (
        <section>
          <div className="section-head"><h2>Interview notes</h2></div>
          <div className="two-col">
            <div>
              <h3>Strengths</h3>
              {report.interview.strengths.length ? <ul className="plain">{report.interview.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul> : <p className="muted">None noted.</p>}
            </div>
            <div>
              <h3>Concerns</h3>
              {report.interview.concerns.length ? <ul className="plain">{report.interview.concerns.map((s, i) => <li key={i}>{s}</li>)}</ul> : <p className="muted">None noted.</p>}
            </div>
          </div>
          {report.interview.questions.length > 0 && (
            <>
              <h3>Questions and answers</h3>
              <ul className="timed-list">
                {report.interview.questions.map((q, i) => (
                  <li key={i}><TimeChip at={q.at} seek={seek} /><span><strong className="block">{q.question}</strong>{q.answer}</span></li>
                ))}
              </ul>
            </>
          )}
          {report.interview.recommendation && (
            <>
              <h3>Overall impression</h3>
              <p>{report.interview.recommendation}</p>
              <p className="fine">An AI impression from this one conversation, to weigh alongside your own judgement.</p>
            </>
          )}
        </section>
      )}

      <section>
        <div className="section-head">
          <h2>Your notes <span className="tag neutral">Private to you</span></h2>
          <span className="fine">{notesState === 'saving' ? 'Saving…' : notesState === 'saved' ? 'Saved' : ''}</span>
        </div>
        <textarea className="notes" placeholder="Write your own notes about this meeting…" value={notes} rows={4} onChange={(e) => { setNotes(e.target.value); setNotesState('idle'); }} onBlur={() => void saveNotes()} />
      </section>
    </div>
  );
}
