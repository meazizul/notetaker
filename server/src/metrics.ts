import type { Chapter, Metrics, Segment, SpeakerMetrics, TimelinePoint } from './types.ts';

const SINGLE_FILLERS = /\b(u+m+|u+h+|er|ah|basically|actually|literally)\b/gi;
const PHRASE_FILLERS = /\b(you know|i mean|sort of|kind of)\b/gi;
// "like" is a filler only when set off by a comma or opening a clause.
const LIKE_FILLER = /(?:,\s*like\b|(?:^|[.!?;]\s+)like\b(?=,)|\blike(?=,))/gi;

export function countFillers(text: string): number {
  const count = (re: RegExp) => (text.match(re) ?? []).length;
  return count(SINGLE_FILLERS) + count(PHRASE_FILLERS) + count(LIKE_FILLER);
}

export function countQuestions(text: string): number {
  return (text.match(/\?+/g) ?? []).length;
}

export function countWords(text: string): number {
  return (text.trim().match(/\S+/g) ?? []).length;
}

const round = (n: number, places = 0) => {
  const f = 10 ** places;
  return Math.round(n * f) / f;
};
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

function sentimentAt(chapters: Chapter[], t: number): number | null {
  if (chapters.length === 0) return null;
  const hit = chapters.find((c) => t >= c.start && t < c.end) ?? chapters[chapters.length - 1];
  return hit.sentiment;
}

function weightedSentiment(chapters: Chapter[]): number {
  let total = 0;
  let weight = 0;
  for (const c of chapters) {
    const d = Math.max(0, c.end - c.start);
    total += c.sentiment * d;
    weight += d;
  }
  return weight > 0 ? round(total / weight) : 50;
}

export function computeMetrics(segments: Segment[], chapters: Chapter[], duration: number): Metrics {
  const ordered = [...segments].sort((a, b) => a.start - b.start || a.idx - b.idx);
  const keys = [...new Set(ordered.map((s) => s.speaker))];
  const sentiment = weightedSentiment(chapters);

  if (ordered.length === 0) {
    return { duration, speakers: [], timeline: [], scores: { report: round((50 + sentiment) / 2), engagement: 50, sentiment } };
  }

  const acc = new Map<string, { talk: number; words: number; fillers: number; questions: number; longest: number }>();
  for (const k of keys) acc.set(k, { talk: 0, words: 0, fillers: 0, questions: 0, longest: 0 });

  let runSpeaker: string | null = null;
  let runStart = 0;
  let runEnd = 0;
  let changes = 0;
  const closeRun = () => {
    if (runSpeaker === null) return;
    const a = acc.get(runSpeaker)!;
    a.longest = Math.max(a.longest, runEnd - runStart);
  };

  for (const s of ordered) {
    const a = acc.get(s.speaker)!;
    a.talk += Math.max(0, s.end - s.start);
    a.words += countWords(s.text);
    a.fillers += countFillers(s.text);
    a.questions += countQuestions(s.text);

    if (runSpeaker === s.speaker && s.start - runEnd < 2) {
      runEnd = Math.max(runEnd, s.end);
    } else {
      if (runSpeaker !== null && runSpeaker !== s.speaker) changes++;
      closeRun();
      runSpeaker = s.speaker;
      runStart = s.start;
      runEnd = s.end;
    }
  }
  closeRun();

  const totalTalk = [...acc.values()].reduce((n, a) => n + a.talk, 0);
  const speakers: SpeakerMetrics[] = keys.map((key) => {
    const a = acc.get(key)!;
    return {
      key,
      talkSeconds: round(a.talk, 1),
      share: totalTalk > 0 ? round(a.talk / totalTalk, 3) : 0,
      words: a.words,
      wpm: a.talk >= 5 ? round(a.words / (a.talk / 60)) : 0,
      fillers: a.fillers,
      fillerRate: a.words > 0 ? round((a.fillers / a.words) * 100, 1) : 0,
      questions: a.questions,
      longestMonologue: round(a.longest, 1),
    };
  });

  const span = Math.max(duration, ordered[ordered.length - 1].end);
  const minutes = Math.max(1, Math.ceil(span / 60));
  const timeline: TimelinePoint[] = [];
  for (let m = 0; m < minutes; m++) {
    const from = m * 60;
    const to = from + 60;
    const talk: Record<string, number> = {};
    for (const k of keys) talk[k] = 0;
    for (const s of ordered) {
      const overlap = Math.min(s.end, to) - Math.max(s.start, from);
      if (overlap > 0) talk[s.speaker] += overlap;
    }
    for (const k of keys) talk[k] = round(talk[k], 1);
    timeline.push({ minute: m, talk, sentiment: sentimentAt(chapters, from + 30 > span ? span - 0.001 : from + 30) });
  }

  const n = keys.length;
  const maxShare = Math.max(...speakers.map((s) => s.share));
  const balance = n <= 1 ? 1 : clamp01(1 - (maxShare - 1 / n) / (1 - 1 / n));
  const perMinute = span > 0 ? 60 / span : 0;
  const turnRate = clamp01((changes * perMinute) / 4);
  const questionRate = clamp01(speakers.reduce((q, s) => q + s.questions, 0) * perMinute);
  const engagement = round(100 * (0.5 * balance + 0.3 * turnRate + 0.2 * questionRate));

  return { duration, speakers, timeline, scores: { report: round((engagement + sentiment) / 2), engagement, sentiment } };
}
