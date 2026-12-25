import type { Meeting } from '../api.ts';
import { formatTime, speakerColor } from '../format.ts';
import { PaceTrack, TimelineChart } from '../components/charts.tsx';
import { Avatar, Empty } from '../components/ui.tsx';

export default function DeepDive({ meeting, seek }: { meeting: Meeting; seek: (t: number) => void }) {
  const metrics = meeting.metrics;
  if (!metrics) return <Empty title="No measurements for this meeting yet" />;
  const bySpeaker = new Map(metrics.speakers.map((s) => [s.key, s]));

  return (
    <div className="deep-dive">
      <section>
        <div className="section-head"><h2>Standings</h2></div>
        <div className="standings">
          <div className="standing head">
            <span>Speaker</span><span>Talk share</span><span>Time</span><span>Pace (words / min)</span><span>Fillers</span><span>Questions</span><span>Longest turn</span>
          </div>
          {meeting.speakers.map((s, i) => {
            const m = bySpeaker.get(s.key);
            if (!m) return null;
            return (
              <div key={s.key} className="standing">
                <span className="who"><Avatar name={s.name} color={speakerColor(i)} /> {s.name}{s.isOwner ? ' (you)' : ''}</span>
                <span className="share"><span className="bar"><i style={{ width: `${m.share * 100}%`, background: speakerColor(i) }} /></span>{Math.round(m.share * 100)}%</span>
                <span>{formatTime(m.talkSeconds)}</span>
                <span className="pace">{m.wpm > 0 ? <><b className={m.wpm >= 130 && m.wpm <= 175 ? '' : 'off'}>{m.wpm}</b><PaceTrack wpm={m.wpm} /></> : <span className="muted">-</span>}</span>
                <span title="Filler words such as um, uh, you know">{m.fillers}<small className="muted">{m.fillerRate} / 100 words</small></span>
                <span>{m.questions}</span>
                <span>{formatTime(m.longestMonologue)}</span>
              </div>
            );
          })}
        </div>
        <p className="fine">The shaded band on the pace track is the 130-175 words-per-minute target zone.</p>
      </section>

      <section>
        <div className="section-head"><h2>Over time</h2></div>
        <TimelineChart metrics={metrics} speakers={meeting.speakers} onSeek={seek} />
      </section>

      <section>
        <div className="section-head"><h2>Scores</h2></div>
        <div className="score-explain">
          <div><b>{metrics.scores.report}</b><span>Report score</span><small>Average of engagement and sentiment.</small></div>
          <div><b>{metrics.scores.engagement}</b><span>Engagement</span><small>Balance of talk time, how often the speaker changed, and questions asked.</small></div>
          <div><b>{metrics.scores.sentiment}</b><span>Sentiment</span><small>How positive the tone was, judged from the words in each chapter.</small></div>
        </div>
        <p className="fine">These are estimates from audio and words only. No video or facial cues are used.</p>
      </section>
    </div>
  );
}
