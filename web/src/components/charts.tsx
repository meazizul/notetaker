import type { Metrics, Speaker } from '../api.ts';
import { formatTime, speakerColor } from '../format.ts';

export function Sparkline({ values, color = 'var(--accent)' }: { values: number[]; color?: string }) {
  if (values.length === 0) return <svg className="sparkline" viewBox="0 0 100 28" />;
  const points = values.length === 1 ? [values[0]!, values[0]!] : values;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const path = points.map((v, i) => `${i === 0 ? 'M' : 'L'}${((i / (points.length - 1)) * 100).toFixed(1)},${(24 - ((v - min) / span) * 20).toFixed(1)}`).join(' ');
  return (
    <svg className="sparkline" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
      <path d={`${path} L100,28 L0,28 Z`} fill={color} opacity="0.12" />
      <path d={path} fill="none" stroke={color} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Who talked in each minute (stacked bars) with the tone of the conversation drawn over it. */
export function TimelineChart({ metrics, speakers, onSeek }: { metrics: Metrics; speakers: Speaker[]; onSeek?: (t: number) => void }) {
  const W = 720;
  const H = 180;
  const pad = { l: 34, r: 34, t: 10, b: 24 };
  const n = Math.max(1, metrics.timeline.length);
  const slot = (W - pad.l - pad.r) / n;
  const barW = Math.max(2, Math.min(28, slot * 0.7));
  const innerH = H - pad.t - pad.b;
  const y = (v: number, max: number) => pad.t + innerH - (v / max) * innerH;
  const every = Math.max(1, Math.ceil(n / 10));
  const sentiment = metrics.timeline.map((p, i) => (p.sentiment === null ? null : `${pad.l + slot * (i + 0.5)},${y(p.sentiment, 100)}`)).filter(Boolean) as string[];

  return (
    <div className="timeline-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Talk time per minute by speaker, with tone">
        {[0, 30, 60].map((s) => (
          <g key={s}>
            <line x1={pad.l} x2={W - pad.r} y1={y(s, 60)} y2={y(s, 60)} className="grid" />
            <text x={pad.l - 6} y={y(s, 60) + 4} textAnchor="end" className="axis">{s}s</text>
            <text x={W - pad.r + 6} y={y(s, 60) + 4} className="axis">{Math.round((s / 60) * 100)}</text>
          </g>
        ))}
        {metrics.timeline.map((p, i) => {
          let stacked = 0;
          const x = pad.l + slot * i + (slot - barW) / 2;
          return (
            <g key={p.minute} className={onSeek ? 'bar clickable' : 'bar'} onClick={() => onSeek?.(p.minute * 60)}>
              <title>{`Minute ${p.minute + 1}: ${speakers.map((s) => `${s.name} ${Math.round(p.talk[s.key] ?? 0)}s`).join(', ')}`}</title>
              <rect x={pad.l + slot * i} y={pad.t} width={slot} height={innerH} fill="transparent" />
              {speakers.map((s, si) => {
                const v = Math.min(60 - stacked, p.talk[s.key] ?? 0);
                if (v <= 0) return null;
                const top = y(stacked + v, 60);
                const rect = <rect key={s.key} x={x} y={top} width={barW} height={y(stacked, 60) - top} fill={speakerColor(si)} rx="1.5" />;
                stacked += v;
                return rect;
              })}
              {i % every === 0 && <text x={pad.l + slot * (i + 0.5)} y={H - 6} textAnchor="middle" className="axis">{formatTime(p.minute * 60)}</text>}
            </g>
          );
        })}
        {sentiment.length > 1 && <polyline points={sentiment.join(' ')} className="tone-line" />}
        {sentiment.length === 1 && <circle cx={sentiment[0]!.split(',')[0]} cy={sentiment[0]!.split(',')[1]} r="3.5" className="tone-dot" />}
      </svg>
      <div className="legend">
        {speakers.map((s, i) => <span key={s.key}><i style={{ background: speakerColor(i) }} /> {s.name}</span>)}
        <span><i className="tone-key" /> Tone (0-100, right axis)</span>
      </div>
    </div>
  );
}

/** A words-per-minute marker on a track with the 130-175 target zone shaded. */
export function PaceTrack({ wpm }: { wpm: number }) {
  const lo = 80;
  const hi = 240;
  const pct = (v: number) => `${((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * 100}%`;
  return (
    <div className="pace-track" title={`${wpm} words per minute. Target zone: 130-175.`}>
      <span className="zone" style={{ left: pct(130), width: `${((175 - 130) / (hi - lo)) * 100}%` }} />
      {wpm > 0 && <span className={`marker ${wpm >= 130 && wpm <= 175 ? 'in' : 'out'}`} style={{ left: pct(wpm) }} />}
    </div>
  );
}
