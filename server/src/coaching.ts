import type { Db } from './db.ts';
import { getMeeting, listMeetings } from './store.ts';

export type CoachingMeeting = { id: string; title: string; startedAt: string; talkSeconds: number; wpm: number; fillerRate: number; questions: number; talkShare: number };
export type Coaching = { averages: { wpm: number; fillerRate: number; questionsPerMeeting: number; talkShare: number }; meetings: CoachingMeeting[] };

const mean = (values: number[], places: number) => {
  if (values.length === 0) return 0;
  const f = 10 ** places;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * f) / f;
};

/** How the owner spoke across their ready meetings in a date range. */
export function coaching(db: Db, range: { from?: string; to?: string } = {}): Coaching {
  const meetings: CoachingMeeting[] = [];
  for (const summary of listMeetings(db, range)) {
    const me = getMeeting(db, summary.id)?.metrics?.speakers.find((s) => s.key === 'me');
    if (!me) continue;
    meetings.push({ id: summary.id, title: summary.title, startedAt: summary.startedAt, talkSeconds: me.talkSeconds, wpm: me.wpm, fillerRate: me.fillerRate, questions: me.questions, talkShare: me.share });
  }
  return {
    averages: {
      wpm: mean(meetings.filter((m) => m.wpm > 0).map((m) => m.wpm), 0),
      fillerRate: mean(meetings.map((m) => m.fillerRate), 1),
      questionsPerMeeting: mean(meetings.map((m) => m.questions), 1),
      talkShare: mean(meetings.map((m) => m.talkShare), 3),
    },
    meetings,
  };
}
