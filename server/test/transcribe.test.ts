import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectSpeechRegions, parseWhisperJson } from '../src/transcribe.ts';

const RATE = 16000;
function pcm(parts: { seconds: number; amp: number; noise?: number }[]): Int16Array {
  const total = parts.reduce((n, p) => n + Math.round(p.seconds * RATE), 0);
  const out = new Int16Array(total);
  let i = 0;
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
  for (const p of parts) {
    const n = Math.round(p.seconds * RATE);
    for (let k = 0; k < n; k++, i++) out[i] = Math.round(p.amp * Math.sin((2 * Math.PI * 220 * k) / RATE) + (p.noise ?? 0) * rand());
  }
  return out;
}
const near = (actual: number, expected: number, tol = 0.3) => assert.ok(Math.abs(actual - expected) <= tol, `${actual} not within ${tol} of ${expected}`);

test('detectSpeechRegions finds the loud stretches between silences', () => {
  const r = detectSpeechRegions(pcm([{ seconds: 1, amp: 0 }, { seconds: 2, amp: 8000 }, { seconds: 2, amp: 0 }, { seconds: 1, amp: 8000 }]), RATE);
  assert.equal(r.length, 2);
  near(r[0].start, 1); near(r[0].end, 3);
  near(r[1].start, 5); near(r[1].end, 6);
});

test('detectSpeechRegions returns nothing for digital silence', () => {
  assert.deepEqual(detectSpeechRegions(new Int16Array(RATE * 5), RATE), []);
});

test('detectSpeechRegions returns nothing for faint room noise only', () => {
  assert.deepEqual(detectSpeechRegions(pcm([{ seconds: 5, amp: 0, noise: 20 }]), RATE), []);
});

test('detectSpeechRegions separates speech from a steady noise floor', () => {
  const r = detectSpeechRegions(pcm([{ seconds: 2, amp: 0, noise: 60 }, { seconds: 2, amp: 6000, noise: 60 }, { seconds: 2, amp: 0, noise: 60 }]), RATE);
  assert.equal(r.length, 1);
  near(r[0].start, 2); near(r[0].end, 4);
});

test('detectSpeechRegions joins speech separated by a pause shorter than one second', () => {
  const r = detectSpeechRegions(pcm([{ seconds: 1, amp: 8000 }, { seconds: 0.5, amp: 0 }, { seconds: 1, amp: 8000 }]), RATE);
  assert.equal(r.length, 1);
  near(r[0].start, 0); near(r[0].end, 2.5);
});

test('detectSpeechRegions drops clicks shorter than 0.3 seconds', () => {
  const r = detectSpeechRegions(pcm([{ seconds: 2, amp: 0 }, { seconds: 0.1, amp: 8000 }, { seconds: 2, amp: 0 }, { seconds: 1, amp: 8000 }]), RATE);
  assert.equal(r.length, 1);
  near(r[0].start, 4.1);
});

const FIXTURE = JSON.stringify({
  result: { language: 'en' },
  transcription: [
    { offsets: { from: 0, to: 4200 }, text: ' Sure, I am a senior engineer.' },
    { offsets: { from: 4200, to: 5000 }, text: ' [BLANK_AUDIO]' },
    { offsets: { from: 5000, to: 6000 }, text: ' (music)' },
    { offsets: { from: 6000, to: 6500 }, text: '   ' },
    { offsets: { from: 6500, to: 9000 }, text: ' We own the routing service.' },
  ],
});

test('parseWhisperJson returns trimmed speech segments in seconds', () => {
  assert.deepEqual(parseWhisperJson(FIXTURE), [
    { start: 0, end: 4.2, text: 'Sure, I am a senior engineer.' },
    { start: 6.5, end: 9, text: 'We own the routing service.' },
  ]);
});

test('parseWhisperJson shifts timestamps by the chunk offset', () => {
  const r = parseWhisperJson(FIXTURE, 10);
  assert.equal(r[0].start, 10);
  assert.equal(r[1].end, 19);
});

test('parseWhisperJson returns nothing when every line is non-speech', () => {
  const json = JSON.stringify({ transcription: [{ offsets: { from: 0, to: 1000 }, text: ' [BLANK_AUDIO]' }, { offsets: { from: 1000, to: 2000 }, text: '*sighs*' }] });
  assert.deepEqual(parseWhisperJson(json), []);
});

test('detectSpeechRegions returns nothing for a steady hum that is loud but has no speech in it', () => {
  assert.deepEqual(detectSpeechRegions(pcm([{ seconds: 30, amp: 0, noise: 1000 }]), RATE), []);
});

test('detectSpeechRegions returns nothing for noise that wavers but never rises like speech', () => {
  const wavering = Array.from({ length: 30 }, (_, i) => ({ seconds: 1, amp: 0, noise: i % 2 ? 1200 : 600 }));
  assert.deepEqual(detectSpeechRegions(pcm(wavering), RATE), []);
});

test('detectSpeechRegions still finds speech over a loud noise floor', () => {
  const r = detectSpeechRegions(pcm([{ seconds: 2, amp: 0, noise: 600 }, { seconds: 2, amp: 8000, noise: 600 }, { seconds: 2, amp: 0, noise: 600 }]), RATE);
  assert.equal(r.length, 1);
  near(r[0].start, 2); near(r[0].end, 4);
});

test('parseWhisperJson drops a couple of words stretched over a long span, which is what Whisper invents for noise', () => {
  const json = JSON.stringify({ transcription: [
    { offsets: { from: 0, to: 30000 }, text: ' Thank you.' },
    { offsets: { from: 30000, to: 31500 }, text: ' Thank you.' },
    { offsets: { from: 32000, to: 50000 }, text: ' We ran both pipelines side by side for two weeks.' },
  ] });
  assert.deepEqual(parseWhisperJson(json).map((s) => s.start), [30, 32]);
});
