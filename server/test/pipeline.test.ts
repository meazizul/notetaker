import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createPipeline } from '../src/pipeline.ts';
import { createQueue } from '../src/queue.ts';
import { importUpload, recoverStuck, scanSessions } from '../src/ingest.ts';
import { getMeeting, replaceSegments, updateMeeting } from '../src/store.ts';
import { harness, writeSession } from './helpers.ts';
import { sourceLabel } from '../src/sources.ts';

function imported(h = harness()) {
  writeSession(h.config, '20261220-150000');
  const [id] = scanSessions(h.deps);
  return { h, id };
}

test('scanSessions imports a completed session as a queued Zoom meeting', () => {
  const { h, id } = imported();
  assert.equal(id, '20261220-150000');
  const m = getMeeting(h.db, id)!;
  assert.equal(m.status, 'queued');
  assert.equal(m.source, 'zoom');
  assert.equal(m.startedAt, '2026-12-20T15:00:00Z');
  assert.ok(existsSync(join(h.config.meetingsDir, id, 'me.wav')));
  assert.ok(!existsSync(join(h.config.sessionsDir, id)));
});

test('scanSessions ignores a session the recorder has not finished', () => {
  const h = harness();
  writeSession(h.config, '20261220-160000', { complete: false });
  assert.deepEqual(scanSessions(h.deps), []);
  assert.ok(existsSync(join(h.config.sessionsDir, '20261220-160000')));
});

test('scanSessions does not import the same session twice', () => {
  const { h } = imported();
  writeSession(h.config, '20261220-150000');
  assert.deepEqual(scanSessions(h.deps), []);
});

test('scanSessions still imports a session whose meta.json is unreadable', () => {
  const h = harness();
  writeSession(h.config, '20261221-090000', { meta: '{not json' });
  const [id] = scanSessions(h.deps);
  assert.equal(getMeeting(h.db, id)!.startedAt, '2026-12-21T09:00:00');
});

test('a session is transcribed, analysed and becomes ready', async () => {
  const { h, id } = imported();
  await createPipeline(h.deps).process(id);
  const m = getMeeting(h.db, id)!;
  assert.equal(m.status, 'ready');
  assert.equal(m.error, null);
  assert.deepEqual(m.segments.map((s) => s.speaker), ['me', 's1', 'me']);
  assert.equal(m.report!.summary, 'They discussed the routing service.');
  assert.equal(m.title, 'Interview with Priya');
  assert.equal(m.metrics!.speakers.length, 2);
  assert.equal(m.duration, 60);
  assert.deepEqual(m.warnings, []);
});

test('a ready meeting has one mixed audio file and no raw tracks', async () => {
  const { h, id } = imported();
  await createPipeline(h.deps).process(id);
  const dir = join(h.config.meetingsDir, id);
  assert.ok(existsSync(join(dir, 'audio.m4a')));
  assert.ok(!existsSync(join(dir, 'me.wav')) && !existsSync(join(dir, 'others.wav')));
  assert.deepEqual(h.calls.mix, [['me.wav', 'others.wav']]);
});

test('the owner is named from settings and other speakers get the name the AI inferred', async () => {
  const { h, id } = imported();
  h.db.prepare("INSERT INTO settings (key, value) VALUES ('ownerName', 'Jordan')").run();
  await createPipeline(h.deps).process(id);
  assert.deepEqual(getMeeting(h.db, id)!.speakers, [
    { key: 'me', name: 'Jordan', isOwner: true },
    { key: 's1', name: 'Priya', isOwner: false },
  ]);
});

test('when the AI fails the meeting is failed with the reason and the transcript is kept', async () => {
  const { h, id } = imported();
  h.failAi('Claude is not signed in');
  await createPipeline(h.deps).process(id);
  const m = getMeeting(h.db, id)!;
  assert.equal(m.status, 'failed');
  assert.match(m.error!, /not signed in/);
  assert.equal(m.segments.length, 3);
});

test('retrying after an AI failure analyses again without transcribing again', async () => {
  const { h, id } = imported();
  const pipeline = createPipeline(h.deps);
  h.failAi('Usage limit reached');
  await pipeline.process(id);
  h.failAi(null);
  await pipeline.process(id);
  assert.equal(getMeeting(h.db, id)!.status, 'ready');
  assert.deepEqual(h.calls.transcribe, ['me.wav', 'others.wav']);
  assert.equal(h.calls.ai, 2);
});

test('a recording with no speech on either track fails without calling the AI', async () => {
  const { h, id } = imported();
  h.tracks['me.wav'] = [];
  h.tracks['others.wav'] = [];
  await createPipeline(h.deps).process(id);
  const m = getMeeting(h.db, id)!;
  assert.equal(m.status, 'failed');
  assert.equal(m.error, 'No speech was detected in this recording.');
  assert.equal(h.calls.ai, 0);
});

test('a silent microphone track still gives a report, with a warning', async () => {
  const { h, id } = imported();
  h.tracks['me.wav'] = [];
  await createPipeline(h.deps).process(id);
  const m = getMeeting(h.db, id)!;
  assert.equal(m.status, 'ready');
  assert.deepEqual(m.warnings, ['Your microphone track was silent.']);
});

test('a silent other-participants track still gives a report, with a warning', async () => {
  const { h, id } = imported();
  h.tracks['others.wav'] = [];
  await createPipeline(h.deps).process(id);
  assert.deepEqual(getMeeting(h.db, id)!.warnings, ["The other participants' track was silent."]);
});

test('processing a ready meeting again does nothing', async () => {
  const { h, id } = imported();
  const pipeline = createPipeline(h.deps);
  await pipeline.process(id);
  await pipeline.process(id);
  assert.equal(h.calls.ai, 1);
});

test('a title the owner edited is not replaced by the AI title', async () => {
  const { h, id } = imported();
  updateMeeting(h.db, id, { title: 'Priya - round 1', titleEdited: true });
  await createPipeline(h.deps).process(id);
  assert.equal(getMeeting(h.db, id)!.title, 'Priya - round 1');
});

test('an uploaded file becomes a meeting titled after the file, with every voice under one honest label', async () => {
  const h = harness();
  const tmp = join(h.config.uploadsDir, 'tmp-1');
  writeFileSync(tmp, 'mp3');
  const id = importUpload(h.deps, tmp, 'Standup 12 Dec.mp3');
  const before = getMeeting(h.db, id)!;
  assert.equal(before.source, 'upload');
  assert.equal(before.title, 'Standup 12 Dec');
  await createPipeline(h.deps).process(id);
  const m = getMeeting(h.db, id)!;
  assert.equal(m.status, 'ready');
  assert.equal(m.title, 'Standup 12 Dec');
  assert.deepEqual(m.speakers, [{ key: 's1', name: 'All speakers', isOwner: false }], 'one track holds every voice, so no single name is applied');
  assert.deepEqual(h.calls.transcribe, ['source.mp3']);
});

test('recoverStuck returns meetings that were waiting or mid-processing', () => {
  const h = harness();
  for (const [id, status] of [['a', 'queued'], ['b', 'transcribing'], ['c', 'analyzing'], ['d', 'ready'], ['e', 'failed']] as const) {
    h.db.prepare("INSERT INTO meetings (id, title, source, started_at, ended_at, status, created_at) VALUES (?, 't', 'zoom', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', ?, '2026-01-01T00:00:00Z')").run(id, status);
  }
  assert.deepEqual(recoverStuck(h.db).sort(), ['a', 'b', 'c']);
});

test('the queue runs one job at a time, in order, and survives a failing job', async () => {
  const log: string[] = [];
  let running = 0;
  const queue = createQueue(async (id) => {
    running++;
    assert.equal(running, 1);
    log.push(`start ${id}`);
    await new Promise((r) => setTimeout(r, 5));
    running--;
    if (id === 'b') throw new Error('boom');
    log.push(`end ${id}`);
  });
  queue.push('a'); queue.push('b'); queue.push('c'); queue.push('c');
  await queue.idle();
  assert.deepEqual(log, ['start a', 'end a', 'start b', 'start c', 'end c']);
});

test('both tracks are kept as one stereo file so the meeting can be transcribed again', async () => {
  const { h, id } = imported();
  await createPipeline(h.deps).process(id);
  const dir = join(h.config.meetingsDir, id);
  assert.deepEqual(h.calls.stereo, [['me.wav', 'others.wav']]);
  assert.ok(existsSync(join(dir, 'tracks.m4a')));
  assert.ok(existsSync(join(dir, 'audio.m4a')));
  assert.ok(!existsSync(join(dir, 'me.wav')) && !existsSync(join(dir, 'others.wav')));
});

test('transcribing again rebuilds the transcript from the kept tracks, speaker split included', async () => {
  const { h, id } = imported();
  const pipeline = createPipeline(h.deps);
  await pipeline.process(id);
  h.tracks['others.wav'] = [{ start: 5, end: 15, text: 'Ami ekta team lead kori.' }];
  h.calls.transcribe.length = 0;

  replaceSegments(h.db, id, []);
  updateMeeting(h.db, id, { status: 'queued' });
  await pipeline.process(id);

  const m = getMeeting(h.db, id)!;
  assert.equal(m.status, 'ready');
  assert.deepEqual(h.calls.split, ['tracks.m4a']);
  assert.deepEqual(h.calls.transcribe.sort(), ['me.wav', 'others.wav']);
  assert.deepEqual(m.segments.map((s) => s.speaker), ['me', 's1', 'me']);
  assert.equal(m.segments[1].text, 'Ami ekta team lead kori.');
  assert.equal(h.calls.mix.length, 1, 'the playback file is not rebuilt');
  const dir = join(h.config.meetingsDir, id);
  assert.ok(!existsSync(join(dir, 'me.wav')) && !existsSync(join(dir, 'others.wav')), 'the temporary tracks are removed again');
});

test('transcribing an upload again uses its stored audio', async () => {
  const h = harness();
  const tmp = join(h.config.uploadsDir, 'tmp-2');
  writeFileSync(tmp, 'mp3');
  const id = importUpload(h.deps, tmp, 'Call.mp3');
  const pipeline = createPipeline(h.deps);
  await pipeline.process(id);
  h.tracks['audio.m4a'] = [{ start: 1, end: 9, text: 'Second pass.' }];
  replaceSegments(h.db, id, []);
  updateMeeting(h.db, id, { status: 'queued' });
  await pipeline.process(id);
  const m = getMeeting(h.db, id)!;
  assert.equal(m.status, 'ready');
  assert.equal(m.segments[0].text, 'Second pass.');
});

test('when rewriting a finished report fails, the old report stays readable and says why', async () => {
  const { h, id } = imported();
  const pipeline = createPipeline(h.deps);
  await pipeline.process(id);

  updateMeeting(h.db, id, { template: 'interview', status: 'queued' });   // what "switch template" does
  h.failAi('Usage limit reached');
  await pipeline.process(id);
  let m = getMeeting(h.db, id)!;
  assert.equal(m.status, 'ready');
  assert.equal(m.template, 'recap', 'the template goes back to the one the report was written with');
  assert.equal(m.report!.summary, 'They discussed the routing service.');
  assert.ok(m.warnings.some((w) => /could not be rewritten/i.test(w) && /Usage limit reached/.test(w)));

  h.failAi(null);
  updateMeeting(h.db, id, { template: 'interview', status: 'queued' });
  await pipeline.process(id);
  m = getMeeting(h.db, id)!;
  assert.equal(m.status, 'ready');
  assert.equal(m.template, 'interview');
  assert.ok(!m.warnings.some((w) => /could not be rewritten/i.test(w)), 'the note goes away once it works');
});

function importedFrom(app: string) {
  const h = harness();
  writeSession(h.config, '20261220-150000', { meta: JSON.stringify({ id: '20261220-150000', app, startedAt: '2026-12-20T15:00:00Z', endedAt: '2026-12-20T15:01:00Z', tracks: ['me.wav', 'others.wav'] }) });
  const [id] = scanSessions(h.deps);
  return getMeeting(h.db, id!)!;
}

test('a call recorded in a web browser is imported as a browser call', () => {
  for (const app of ['chrome', 'safari', 'arc']) {
    const m = importedFrom(app);
    assert.equal(m.source, 'browser');
    assert.equal(m.title, 'Browser call');
  }
});

test('a call recorded in a meeting app keeps that app as its source', () => {
  const teams = importedFrom('teams');
  assert.equal(teams.source, 'teams');
  assert.equal(teams.title, 'Microsoft Teams meeting');
  const whatsapp = importedFrom('whatsapp');
  assert.equal(whatsapp.source, 'whatsapp');
  assert.equal(whatsapp.title, 'WhatsApp call');
  assert.equal(importedFrom('zoom').source, 'zoom');
});

test('a session from an app the dashboard does not know is a plain meeting', () => {
  const m = importedFrom('some.future.app');
  assert.equal(m.source, 'meeting');
  assert.equal(m.title, 'Meeting');
});

test('every source has a readable label', () => {
  assert.equal(sourceLabel('browser'), 'Web browser');
  assert.equal(sourceLabel('teams'), 'Microsoft Teams');
  assert.equal(sourceLabel('zoom'), 'Zoom');
});
