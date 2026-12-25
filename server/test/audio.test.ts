import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CommandError, PCM_RATE, readPcm, run, splitStereo, toStereoM4a, writeWav } from '../src/audio.ts';
import { loadConfig } from '../src/config.ts';

const config = loadConfig({});
const hasFfmpeg = spawnSync(config.ffmpeg, ['-version']).status === 0;

test('run stops a command that takes longer than its time limit', async () => {
  const started = Date.now();
  await assert.rejects(run('sleep', ['5'], undefined, { timeoutMs: 150 }), (e: any) => e instanceof CommandError && /took too long/.test(e.message));
  assert.ok(Date.now() - started < 2000, 'the command was killed, not waited for');
});

test('run still returns the output of a command that finishes in time', async () => {
  const { stdout } = await run('echo', ['hello'], undefined, { timeoutMs: 5000 });
  assert.equal(stdout.toString().trim(), 'hello');
});

function tone(seconds: number, amp: number): Int16Array {
  const out = new Int16Array(Math.round(seconds * PCM_RATE));
  for (let i = 0; i < out.length; i++) out[i] = Math.round(amp * Math.sin((2 * Math.PI * 300 * i) / PCM_RATE));
  return out;
}
const loudness = (pcm: Int16Array, from: number, to: number) => {
  let sum = 0;
  for (let i = Math.round(from * PCM_RATE); i < Math.round(to * PCM_RATE); i++) sum += Math.abs(pcm[i] ?? 0);
  return sum / ((to - from) * PCM_RATE);
};

test('two tracks stored as one stereo file come back apart as the same two tracks', { skip: !hasFfmpeg }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nt-audio-'));
  const me = new Int16Array(4 * PCM_RATE);       // the owner speaks in the first two seconds
  me.set(tone(2, 9000), 0);
  const others = new Int16Array(4 * PCM_RATE);   // the other side speaks in the last two
  others.set(tone(2, 9000), 2 * PCM_RATE);
  writeWav(join(dir, 'me.wav'), me);
  writeWav(join(dir, 'others.wav'), others);

  await toStereoM4a(config.ffmpeg, join(dir, 'me.wav'), join(dir, 'others.wav'), join(dir, 'tracks.m4a'));
  await splitStereo(config.ffmpeg, join(dir, 'tracks.m4a'), join(dir, 'me2.wav'), join(dir, 'others2.wav'));

  const me2 = await readPcm(config.ffmpeg, join(dir, 'me2.wav'));
  const others2 = await readPcm(config.ffmpeg, join(dir, 'others2.wav'));
  assert.ok(Math.abs(me2.length / PCM_RATE - 4) < 0.2);
  assert.ok(loudness(me2, 0.3, 1.7) > 3000 && loudness(me2, 2.3, 3.7) < 200, 'the owner is only on the first track');
  assert.ok(loudness(others2, 2.3, 3.7) > 3000 && loudness(others2, 0.3, 1.7) < 200, 'the other side is only on the second track');
});
