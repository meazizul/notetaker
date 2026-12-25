import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.ts';
import { transcribe } from '../src/transcribe.ts';
import { diarize } from '../src/diarize.ts';
import { mergeTracks } from '../src/merge.ts';

const config = loadConfig();
const available = spawnSync(config.whisperCli, ['--help']).status === 0 && existsSync(config.whisperModel) && process.platform === 'darwin' && !process.env.FAST;

test('a two-track sample session becomes an ordered transcript with the right speakers', { skip: !available, timeout: 180_000 }, async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'nt-sample-')), 'session');
  execFileSync(join(import.meta.dirname, '../../scripts/make-sample.sh'), [dir], { stdio: 'ignore' });
  const opts = { ffmpeg: config.ffmpeg, whisperCli: config.whisperCli, model: config.whisperModel, language: 'auto' };
  const me = await transcribe(join(dir, 'me.wav'), { ...opts, workDir: join(dir, 'w-me') });
  const others = await transcribe(join(dir, 'others.wav'), { ...opts, workDir: join(dir, 'w-others') });
  const segments = mergeTracks(me, await diarize(join(dir, 'others.wav'), others));

  const said = (speaker: string, phrase: RegExp) => segments.find((s) => s.speaker === speaker && phrase.test(s.text));
  assert.ok(said('me', /current role/i), 'owner question is attributed to the owner');
  assert.ok(said('s1', /logistics company/i), 'candidate answer is attributed to the other speaker');
  assert.ok(said('me', /current role/i)!.start < said('s1', /logistics company/i)!.start, 'question comes before its answer');
  assert.ok(said('s1', /logistics company/i)!.start < said('me', /hardest technical problem/i)!.start, 'answer comes before the next question');
  assert.equal(segments[0].speaker, 'me');
  assert.ok(segments.length >= 10, `expected at least 10 turns, got ${segments.length}`);
});
