import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeTracks } from '../src/merge.ts';

const raw = (start: number, end: number, text: string) => ({ start, end, text });
const other = (start: number, end: number, text: string, speaker = 's1') => ({ speaker, seg: raw(start, end, text) });

test('mergeTracks orders both tracks by start time and numbers them', () => {
  const out = mergeTracks([raw(0, 4, 'Hi there.'), raw(12, 15, 'Great.')], [other(5, 11, 'Hello, thanks for having me.')]);
  assert.deepEqual(out.map((s) => [s.idx, s.speaker, s.text]), [
    [0, 'me', 'Hi there.'],
    [1, 's1', 'Hello, thanks for having me.'],
    [2, 'me', 'Great.'],
  ]);
});

test('mergeTracks drops a microphone line that is an echo of the other track', () => {
  const out = mergeTracks(
    [raw(5.2, 10.8, 'hello thanks for having me today'), raw(12, 15, 'Great, let us start.')],
    [other(5, 11, 'Hello, thanks for having me today.')],
  );
  assert.deepEqual(out.map((s) => s.speaker), ['s1', 'me']);
});

test('mergeTracks keeps a microphone line that overlaps in time but says something else', () => {
  const out = mergeTracks([raw(6, 9, 'Sorry to interrupt, one question.')], [other(5, 11, 'Hello, thanks for having me today.')]);
  assert.equal(out.length, 2);
});

test('mergeTracks keeps identical words said at different times', () => {
  const out = mergeTracks([raw(20, 22, 'Thank you very much.')], [other(5, 7, 'Thank you very much.')]);
  assert.equal(out.length, 2);
});

test('mergeTracks joins consecutive lines from one speaker separated by under a second', () => {
  const out = mergeTracks([], [other(0, 4, 'I lead a team of four,'), other(4.3, 8, 'and we own routing.'), other(12, 14, 'Later thought.')]);
  assert.deepEqual(out.map((s) => [s.start, s.end, s.text]), [
    [0, 8, 'I lead a team of four, and we own routing.'],
    [12, 14, 'Later thought.'],
  ]);
});

test('mergeTracks does not join lines when another speaker talks in between', () => {
  const out = mergeTracks([raw(4.1, 4.2, 'Mm.')], [other(0, 4, 'First part,'), other(4.3, 8, 'second part.')]);
  assert.equal(out.length, 3);
});

test('mergeTracks stops joining once a line is 30 seconds long', () => {
  const out = mergeTracks([], [other(0, 20, 'a'), other(20.2, 31, 'b'), other(31.2, 40, 'c')]);
  assert.deepEqual(out.map((s) => s.text), ['a b', 'c']);
});

test('mergeTracks with nothing on either track returns an empty list', () => {
  assert.deepEqual(mergeTracks([], []), []);
});
