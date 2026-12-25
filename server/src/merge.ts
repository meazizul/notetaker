import type { RawSegment, Segment } from './types.ts';

const words = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, ' ').split(/\s+/).filter(Boolean);

/** True when a microphone line is the other participants' audio leaking into the microphone. */
function isEcho(me: RawSegment, others: RawSegment[]): boolean {
  const length = me.end - me.start;
  if (length <= 0) return false;
  let overlap = 0;
  const heard = new Set<string>();
  for (const o of others) {
    const shared = Math.min(me.end, o.end) - Math.max(me.start, o.start);
    if (shared <= 0) continue;
    overlap += shared;
    for (const w of words(o.text)) heard.add(w);
  }
  if (overlap / length <= 0.5) return false;
  const mine = words(me.text);
  if (mine.length === 0) return true;
  return mine.filter((w) => heard.has(w)).length / mine.length > 0.6;
}

/** Combines the owner's track and the other participants' track into one ordered transcript. */
export function mergeTracks(me: RawSegment[], others: { speaker: string; seg: RawSegment }[]): Segment[] {
  const otherSegs = others.map((o) => o.seg);
  const all = [
    ...others.map((o) => ({ speaker: o.speaker, ...o.seg, rank: 0 })),
    ...me.filter((m) => !isEcho(m, otherSegs)).map((m) => ({ speaker: 'me', ...m, rank: 1 })),
  ].sort((a, b) => a.start - b.start || a.rank - b.rank);

  const out: Segment[] = [];
  for (const s of all) {
    const prev = out[out.length - 1];
    if (prev && prev.speaker === s.speaker && s.start - prev.end < 1 && prev.end - prev.start < 30) {
      prev.end = Math.max(prev.end, s.end);
      prev.text = `${prev.text} ${s.text}`;
    } else {
      out.push({ idx: out.length, speaker: s.speaker, start: s.start, end: s.end, text: s.text });
    }
  }
  return out;
}
