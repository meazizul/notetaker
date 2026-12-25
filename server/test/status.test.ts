import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from '../src/app.ts';
import { harness } from './helpers.ts';

function setup() {
  const h = harness();
  const app = createApp({ db: h.db, config: h.config, ai: h.deps.ai, queue: { push() {}, size: () => 2, idle: async () => {} } });
  const status = async () => (await app.request('http://127.0.0.1:4747/api/status')).json();
  const heartbeat = (state: string, ageSeconds: number) =>
    writeFileSync(join(h.config.dataDir, 'recorder.json'), JSON.stringify({ state, since: '2026-12-20T15:00:00Z', updatedAt: new Date(Date.now() - ageSeconds * 1000).toISOString() }));
  return { h, status, heartbeat };
}

test('status reports the recorder as not running when it has never checked in', async () => {
  const { h, status } = setup();
  const s = await status();
  assert.deepEqual(s.recorder, { running: false, state: null, since: null });
  assert.equal(s.dataDir, h.config.dataDir);
  assert.equal(s.queue, 2);
});

test('status reports what the recorder is doing when it checked in recently', async () => {
  const { status, heartbeat } = setup();
  heartbeat('recording', 3);
  assert.deepEqual((await status()).recorder, { running: true, state: 'recording', since: '2026-12-20T15:00:00Z' });
});

test('status treats a recorder that stopped checking in as not running', async () => {
  const { status, heartbeat } = setup();
  heartbeat('idle', 120);
  assert.equal((await status()).recorder.running, false);
});

test('status survives a half-written recorder file', async () => {
  const { h, status } = setup();
  writeFileSync(join(h.config.dataDir, 'recorder.json'), '{"state":');
  assert.equal((await status()).recorder.running, false);
});

test('status says which tools are installed', async () => {
  const { status } = setup();
  const s = await status();
  assert.deepEqual(Object.keys(s.tools).sort(), ['claude', 'ffmpeg', 'whisper', 'whisperModel']);
  assert.equal(typeof s.tools.ffmpeg, 'boolean');
});
