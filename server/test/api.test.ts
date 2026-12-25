import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from '../src/app.ts';
import { getMeeting } from '../src/store.ts';
import { harness, seedMeeting } from './helpers.ts';

function setup() {
  const h = harness();
  const pushed: string[] = [];
  const app = createApp({ db: h.db, config: h.config, ai: h.deps.ai, queue: { push: (id) => pushed.push(id), size: () => pushed.length, idle: async () => {} } });
  const call = (path: string, init?: RequestInit) => app.request(`http://127.0.0.1:4747/api${path}`, init);
  const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { h, app, call, json, pushed };
}

test('GET /meetings lists ready meetings newest first', async () => {
  const { h, call } = setup();
  seedMeeting(h.db, { id: 'old', startedAt: '2026-12-01T10:00:00Z' });
  seedMeeting(h.db, { id: 'new', startedAt: '2026-12-20T10:00:00Z' });
  seedMeeting(h.db, { id: 'broken', status: 'failed', error: 'nope' });
  const list = await (await call('/meetings')).json();
  assert.deepEqual(list.map((m: any) => m.id), ['new', 'old']);
  assert.equal(typeof list[0].score, 'number');
});

test('GET /meetings?tab=incomplete lists everything that is not ready', async () => {
  const { h, call } = setup();
  seedMeeting(h.db, { id: 'done' });
  seedMeeting(h.db, { id: 'broken', status: 'failed', error: 'nope' });
  seedMeeting(h.db, { id: 'waiting', status: 'queued' });
  const list = await (await call('/meetings?tab=incomplete')).json();
  assert.deepEqual(list.map((m: any) => m.id).sort(), ['broken', 'waiting']);
  assert.equal(list.find((m: any) => m.id === 'broken').error, 'nope');
});

test('GET /meetings filters by title text, date range, source and folder', async () => {
  const { h, call, json } = setup();
  seedMeeting(h.db, { id: 'a', title: 'Interview with Priya', startedAt: '2026-12-01T10:00:00Z' });
  seedMeeting(h.db, { id: 'b', title: 'Weekly sync', startedAt: '2026-12-10T10:00:00Z', source: 'upload' });
  seedMeeting(h.db, { id: 'c', title: 'Interview with Omar', startedAt: '2026-12-20T10:00:00Z' });
  const ids = async (query: string) => (await (await call(`/meetings?${query}`)).json()).map((m: any) => m.id);
  assert.deepEqual(await ids('q=interview'), ['c', 'a']);
  assert.deepEqual(await ids('from=2026-12-05T00:00:00Z&to=2026-12-15T00:00:00Z'), ['b']);
  assert.deepEqual(await ids('source=upload'), ['b']);
  const folder = await (await call('/folders', json('POST', { name: 'Hiring' }))).json();
  await call('/meetings/a/folders', json('PUT', { folderIds: [folder.id] }));
  assert.deepEqual(await ids(`folder=${folder.id}`), ['a']);
});

test('a title filter treats % and _ as plain characters', async () => {
  const { h, call } = setup();
  seedMeeting(h.db, { id: 'a', title: 'Budget review' });
  assert.deepEqual(await (await call('/meetings?q=%25')).json(), []);
});

test('GET /meetings/:id returns the full meeting, or 404 when unknown', async () => {
  const { h, call } = setup();
  seedMeeting(h.db, { id: 'a' });
  const m = await (await call('/meetings/a')).json();
  assert.equal(m.segments.length, 3);
  assert.equal(m.report.summary, 'They discussed the routing service.');
  assert.equal((await call('/meetings/nope')).status, 404);
});

test('PATCH /meetings/:id saves title, notes and an edited summary', async () => {
  const { h, call, json } = setup();
  seedMeeting(h.db, { id: 'a' });
  const res = await call('/meetings/a', json('PATCH', { title: 'Priya - round 1', notes: 'Strong on systems.', summary: 'My own summary.' }));
  assert.equal(res.status, 200);
  const m = getMeeting(h.db, 'a')!;
  assert.equal(m.title, 'Priya - round 1');
  assert.equal(m.notes, 'Strong on systems.');
  assert.equal(m.report!.summary, 'My own summary.');
});

test('PATCH /meetings/:id rejects an empty title', async () => {
  const { h, call, json } = setup();
  seedMeeting(h.db, { id: 'a' });
  assert.equal((await call('/meetings/a', json('PATCH', { title: '   ' }))).status, 400);
  assert.equal(getMeeting(h.db, 'a')!.title, 'Interview with Priya');
});

test('PUT /meetings/:id/speakers/:key renames a speaker everywhere in that report', async () => {
  const { h, call, json } = setup();
  seedMeeting(h.db, { id: 'a' });
  assert.equal((await call('/meetings/a/speakers/s1', json('PUT', { name: 'Priya Raman' }))).status, 200);
  const m = await (await call('/meetings/a')).json();
  assert.equal(m.speakers.find((s: any) => s.key === 's1').name, 'Priya Raman');
  assert.equal((await call('/meetings/a/speakers/zz', json('PUT', { name: 'X' }))).status, 404);
});

test('DELETE /meetings/:id removes the meeting, its transcript and its files', async () => {
  const { h, call } = setup();
  seedMeeting(h.db, { id: 'a' });
  const dir = join(h.config.meetingsDir, 'a');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'audio.m4a'), 'x');
  assert.equal((await call('/meetings/a', { method: 'DELETE' })).status, 200);
  assert.equal((await call('/meetings/a')).status, 404);
  assert.ok(!existsSync(dir));
  assert.equal((h.db.prepare("SELECT COUNT(*) AS n FROM segments WHERE meeting_id = 'a'").get() as any).n, 0);
});

test('POST /meetings/:id/retry re-queues a failed meeting', async () => {
  const { h, call, pushed } = setup();
  seedMeeting(h.db, { id: 'a', status: 'failed', error: 'Usage limit reached' });
  assert.equal((await call('/meetings/a/retry', { method: 'POST' })).status, 200);
  assert.equal(getMeeting(h.db, 'a')!.status, 'queued');
  assert.equal(getMeeting(h.db, 'a')!.error, null);
  assert.deepEqual(pushed, ['a']);
});

test('POST /meetings/:id/regenerate switches the template and re-queues', async () => {
  const { h, call, json, pushed } = setup();
  seedMeeting(h.db, { id: 'a' });
  assert.equal((await call('/meetings/a/regenerate', json('POST', { template: 'interview' }))).status, 200);
  const m = getMeeting(h.db, 'a')!;
  assert.equal(m.template, 'interview');
  assert.equal(m.status, 'queued');
  assert.deepEqual(pushed, ['a']);
  assert.equal((await call('/meetings/a/regenerate', json('POST', { template: 'nonsense' }))).status, 400);
});

test('GET /meetings/:id/export?format=md has the summary, action items and transcript', async () => {
  const { h, call } = setup();
  seedMeeting(h.db, { id: 'a' });
  const res = await call('/meetings/a/export?format=md');
  const md = await res.text();
  assert.match(res.headers.get('content-disposition')!, /attachment; filename="Interview with Priya\.md"/);
  assert.ok(md.startsWith('# Interview with Priya'));
  assert.ok(md.includes('They discussed the routing service.'));
  assert.ok(md.includes('- [ ] Jordan will send the exercise by Friday. (0:20)'));
  assert.ok(md.includes('**Priya** (0:05): I lead a team of four on the routing service.'));
});

test('GET /meetings/:id/export?format=txt is the plain transcript', async () => {
  const { h, call } = setup();
  seedMeeting(h.db, { id: 'a' });
  const txt = await (await call('/meetings/a/export?format=txt')).text();
  assert.equal(txt.split('\n')[1], '[0:05] Priya: I lead a team of four on the routing service.');
});

test('GET /meetings/:id/audio serves the file and honours Range requests', async () => {
  const { h, call } = setup();
  seedMeeting(h.db, { id: 'a' });
  mkdirSync(join(h.config.meetingsDir, 'a'), { recursive: true });
  writeFileSync(join(h.config.meetingsDir, 'a', 'audio.m4a'), '0123456789');
  const full = await call('/meetings/a/audio');
  assert.equal(full.status, 200);
  assert.equal(full.headers.get('accept-ranges'), 'bytes');
  assert.equal(await full.text(), '0123456789');
  const part = await call('/meetings/a/audio', { headers: { range: 'bytes=2-5' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 2-5/10');
  assert.equal(await part.text(), '2345');
  const tail = await call('/meetings/a/audio', { headers: { range: 'bytes=7-' } });
  assert.equal(await tail.text(), '789');
  assert.equal((await call('/meetings/a/audio', { headers: { range: 'bytes=50-60' } })).status, 416);
});

test('GET /meetings/:id/audio is 404 when there is no audio yet', async () => {
  const { h, call } = setup();
  seedMeeting(h.db, { id: 'a', status: 'queued' });
  assert.equal((await call('/meetings/a/audio')).status, 404);
});

test('POST /upload queues an audio file and rejects other file types', async () => {
  const { h, call, pushed } = setup();
  const form = new FormData();
  form.append('file', new File(['audio-bytes'], 'Standup.mp3', { type: 'audio/mpeg' }));
  const res = await call('/upload', { method: 'POST', body: form });
  assert.equal(res.status, 200);
  const { id } = await res.json();
  assert.deepEqual(pushed, [id]);
  assert.equal(getMeeting(h.db, id)!.title, 'Standup');
  assert.ok(existsSync(join(h.config.meetingsDir, id, 'source.mp3')));

  const bad = new FormData();
  bad.append('file', new File(['x'], 'notes.pdf'));
  const rejected = await call('/upload', { method: 'POST', body: bad });
  assert.equal(rejected.status, 400);
  assert.match((await rejected.json()).error, /audio/i);
});

test('folders can be created, renamed, listed with report counts, and deleted', async () => {
  const { h, call, json } = setup();
  seedMeeting(h.db, { id: 'a' });
  const folder = await (await call('/folders', json('POST', { name: 'Hiring' }))).json();
  await call('/meetings/a/folders', json('PUT', { folderIds: [folder.id] }));
  await call(`/folders/${folder.id}`, json('PATCH', { name: 'Hiring 2027' }));
  assert.deepEqual((await (await call('/folders')).json()).map((f: any) => [f.name, f.reportCount]), [['Hiring 2027', 1]]);
  assert.equal((await call('/folders', json('POST', { name: '  ' }))).status, 400);
  assert.equal((await call(`/folders/${folder.id}`, { method: 'DELETE' })).status, 200);
  assert.deepEqual(await (await call('/folders')).json(), []);
  assert.deepEqual(getMeeting(h.db, 'a')!.folderIds, []);
});

test('settings have defaults and can be changed', async () => {
  const { call, json } = setup();
  assert.deepEqual(await (await call('/settings')).json(), { ownerName: 'You', model: 'sonnet', language: 'auto' });
  const saved = await (await call('/settings', json('PUT', { ownerName: 'Jordan' }))).json();
  assert.equal(saved.ownerName, 'Jordan');
});

test('requests addressed to another host name are refused', async () => {
  const { app } = setup();
  const res = await app.request('http://evil.example/api/meetings');
  assert.equal(res.status, 403);
});

test('a change requested by another website is refused', async () => {
  const { h, call } = setup();
  seedMeeting(h.db, { id: 'a' });
  const res = await call('/meetings/a', { method: 'DELETE', headers: { origin: 'https://evil.example' } });
  assert.equal(res.status, 403);
  assert.ok(getMeeting(h.db, 'a'));
});

test('a malformed JSON body is a 400, not a crash', async () => {
  const { h, call } = setup();
  seedMeeting(h.db, { id: 'a' });
  const res = await call('/meetings/a', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{oops' });
  assert.equal(res.status, 400);
});

test('POST /meetings/:id/retranscribe clears the transcript and re-queues', async () => {
  const { h, call, pushed } = setup();
  seedMeeting(h.db, { id: 'a' });
  assert.ok(getMeeting(h.db, 'a')!.segments.length > 0);
  assert.equal((await call('/meetings/a/retranscribe', { method: 'POST' })).status, 200);
  const m = getMeeting(h.db, 'a')!;
  assert.equal(m.segments.length, 0);
  assert.equal(m.status, 'queued');
  assert.deepEqual(pushed, ['a']);
  assert.equal((await call('/meetings/nope/retranscribe', { method: 'POST' })).status, 404);
});
