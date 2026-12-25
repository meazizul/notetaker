import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.ts';
import type { Segment } from '../src/types.ts';
import { harness, seedMeeting } from './helpers.ts';

function setup() {
  const h = harness();
  const app = createApp({ db: h.db, config: h.config, ai: h.deps.ai, queue: { push() {}, size: () => 0, idle: async () => {} } });
  const get = async (path: string) => (await app.request(`http://127.0.0.1:4747/api${path}`)).json();
  return { h, get };
}

const fast: Segment[] = [
  { idx: 0, speaker: 'me', start: 0, end: 60, text: `${'word '.repeat(148)}really? sure?` },
  { idx: 1, speaker: 's1', start: 60, end: 120, text: 'ok' },
];

test('coaching averages the owner\'s pace, fillers, questions and talk share across meetings', async () => {
  const { h, get } = setup();
  seedMeeting(h.db, { id: 'a', startedAt: '2026-12-01T10:00:00Z' }); // owner: 13 words in 8 s, 1 filler, 0 questions, 8 of 18 s
  seedMeeting(h.db, { id: 'b', startedAt: '2026-12-20T10:00:00Z', segments: fast }); // owner: 150 wpm, 0 fillers, 2 questions, half the time
  const c = await get('/coaching');
  assert.equal(c.averages.wpm, 124);
  assert.equal(c.averages.questionsPerMeeting, 1);
  assert.ok(Math.abs(c.averages.fillerRate - 3.85) <= 0.06, `filler rate ${c.averages.fillerRate}`);
  assert.equal(c.averages.talkShare, 0.472);
  assert.deepEqual(c.meetings.map((m: any) => [m.id, m.wpm, m.questions]), [['b', 150, 2], ['a', 98, 0]]);
  assert.equal(c.meetings[0].title, 'Interview with Priya');
});

test('coaching only counts meetings inside the date range', async () => {
  const { h, get } = setup();
  seedMeeting(h.db, { id: 'a', startedAt: '2026-12-01T10:00:00Z' });
  seedMeeting(h.db, { id: 'b', startedAt: '2026-12-20T10:00:00Z', segments: fast });
  const c = await get('/coaching?from=2026-12-10T00:00:00Z&to=2026-12-31T00:00:00Z');
  assert.deepEqual(c.meetings.map((m: any) => m.id), ['b']);
  assert.equal(c.averages.wpm, 150);
});

test('coaching with no meetings is all zeros', async () => {
  const { get } = setup();
  assert.deepEqual(await get('/coaching'), { averages: { wpm: 0, fillerRate: 0, questionsPerMeeting: 0, talkShare: 0 }, meetings: [] });
});

test('coaching skips meetings where the owner did not speak or that are not ready', async () => {
  const { h, get } = setup();
  seedMeeting(h.db, { id: 'upload', source: 'upload', segments: [{ idx: 0, speaker: 's1', start: 0, end: 30, text: 'Only someone else.' }] });
  seedMeeting(h.db, { id: 'failed', status: 'failed', error: 'x' });
  assert.deepEqual((await get('/coaching')).meetings, []);
});
