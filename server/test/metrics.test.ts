import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeMetrics, countFillers, countQuestions } from '../src/metrics.ts';
import type { Segment, Chapter } from '../src/types.ts';

const words = (n: number) => Array.from({ length: n }, () => 'word').join(' ');
const seg = (idx: number, speaker: string, start: number, end: number, text = 'hello there'): Segment => ({ idx, speaker, start, end, text });

test('talk share is each speaker\'s seconds over total talk seconds', () => {
  const m = computeMetrics([seg(0, 'me', 0, 60), seg(1, 's1', 60, 80)], [], 80);
  const me = m.speakers.find((s) => s.key === 'me')!;
  const s1 = m.speakers.find((s) => s.key === 's1')!;
  assert.equal(me.talkSeconds, 60);
  assert.equal(me.share, 0.75);
  assert.equal(s1.share, 0.25);
});

test('words per minute is words over talk minutes', () => {
  const m = computeMetrics([seg(0, 'me', 0, 60, words(150))], [], 60);
  assert.equal(m.speakers[0].wpm, 150);
});

test('wpm is 0 when a speaker talked for under 5 seconds', () => {
  const m = computeMetrics([seg(0, 'me', 0, 3, 'yes ok sure')], [], 3);
  assert.equal(m.speakers[0].wpm, 0);
});

test('countFillers counts um, like and you know', () => {
  assert.equal(countFillers('Um, so, like, you know'), 3);
});

test('countFillers ignores "like" used as a verb', () => {
  assert.equal(countFillers('I like the plan and would like to continue'), 0);
});

test('countFillers counts multi-word fillers once each', () => {
  assert.equal(countFillers('I mean, it is sort of basically done, uh'), 4);
});

test('countQuestions counts question marks', () => {
  assert.equal(countQuestions('Why? How so? Fine.'), 2);
});

test('longest monologue joins same-speaker segments with gaps under 2 seconds', () => {
  const m = computeMetrics(
    [seg(0, 'me', 0, 10), seg(1, 'me', 11, 20), seg(2, 'me', 25, 30), seg(3, 's1', 30, 34)],
    [],
    34,
  );
  assert.equal(m.speakers.find((s) => s.key === 'me')!.longestMonologue, 20);
});

test('a monologue ends when another speaker talks in between', () => {
  const m = computeMetrics([seg(0, 'me', 0, 10), seg(1, 's1', 10, 10.5), seg(2, 'me', 10.5, 20)], [], 20);
  assert.equal(m.speakers.find((s) => s.key === 'me')!.longestMonologue, 10);
});

test('filler rate is fillers per 100 words', () => {
  const m = computeMetrics([seg(0, 'me', 0, 30, 'um ' + words(49))], [], 30);
  assert.equal(m.speakers[0].fillers, 1);
  assert.equal(m.speakers[0].fillerRate, 2);
});

test('empty input gives zeroed metrics without NaN', () => {
  const m = computeMetrics([], [], 0);
  assert.deepEqual(m.speakers, []);
  assert.deepEqual(m.timeline, []);
  assert.deepEqual(m.scores, { report: 50, engagement: 50, sentiment: 50 });
  assert.ok(!JSON.stringify(m).includes('null'));
});

test('sentiment score is the duration-weighted mean of chapter sentiment', () => {
  const chapters: Chapter[] = [
    { title: 'a', start: 0, end: 30, summary: '', sentiment: 90 },
    { title: 'b', start: 30, end: 120, summary: '', sentiment: 50 },
  ];
  const m = computeMetrics([seg(0, 'me', 0, 120)], chapters, 120);
  assert.equal(m.scores.sentiment, 60);
});

test('engagement is higher for a balanced conversation than a monologue', () => {
  const balanced: Segment[] = [];
  for (let i = 0; i < 20; i++) balanced.push(seg(i, i % 2 ? 's1' : 'me', i * 6, i * 6 + 6, 'What do you think about that?'));
  const lopsided = [seg(0, 'me', 0, 114, words(200)), seg(1, 's1', 114, 120, 'ok')];
  const a = computeMetrics(balanced, [], 120).scores.engagement;
  const b = computeMetrics(lopsided, [], 120).scores.engagement;
  assert.ok(a > b + 30, `balanced ${a} vs lopsided ${b}`);
  assert.ok(a <= 100 && b >= 0);
});

test('timeline has one point per minute with talk seconds per speaker', () => {
  const m = computeMetrics([seg(0, 'me', 0, 50), seg(1, 's1', 50, 90)], [{ title: 'a', start: 0, end: 90, summary: '', sentiment: 70 }], 90);
  assert.equal(m.timeline.length, 2);
  assert.deepEqual(m.timeline[0], { minute: 0, talk: { me: 50, s1: 10 }, sentiment: 70 });
  assert.deepEqual(m.timeline[1], { minute: 1, talk: { me: 0, s1: 30 }, sentiment: 70 });
});
