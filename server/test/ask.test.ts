import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.ts';
import { buildContext, CONTEXT_BUDGET } from '../src/ask.ts';
import { BUILTIN_SKILLS, seedSkills } from '../src/skills.ts';
import { updateMeeting } from '../src/store.ts';
import type { Segment } from '../src/types.ts';
import { harness, seedMeeting } from './helpers.ts';

function setup() {
  const h = harness();
  seedSkills(h.db);
  const app = createApp({ db: h.db, config: h.config, ai: h.deps.ai, queue: { push() {}, size: () => 0, idle: async () => {} } });
  const call = (path: string, init?: RequestInit) => app.request(`http://127.0.0.1:4747/api${path}`, init);
  const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const events = async (res: Response) => (await res.text()).split('\n').filter((l) => l.startsWith('data: ')).map((l) => JSON.parse(l.slice(6)));
  return { h, call, json, events };
}

test('context for one meeting has its summary, action items, notes and named transcript lines', () => {
  const { h } = setup();
  seedMeeting(h.db, { id: 'a' });
  updateMeeting(h.db, 'a', { notes: 'Strong on systems.' });
  const context = buildContext(h.db, { meetingId: 'a', question: 'What did she say?' });
  assert.ok(context.includes('Interview with Priya'));
  assert.ok(context.includes('They discussed the routing service.'));
  assert.ok(context.includes('Jordan will send the exercise by Friday.'));
  assert.ok(context.includes('Strong on systems.'));
  assert.ok(context.includes('[0:05] Priya: I lead a team of four on the routing service.'));
});

test('context for one very long meeting stays within the budget and keeps the lines that match the question', () => {
  const { h } = setup();
  const filler = 'We talked about quarterly planning and the usual status items for a while. ';
  const segments: Segment[] = Array.from({ length: 3000 }, (_, i) => ({ idx: i, speaker: i % 2 ? 's1' : 'me', start: i * 4, end: i * 4 + 4, text: filler }));
  segments[2500].text = 'The kubernetes migration is blocked on the storage driver.';
  seedMeeting(h.db, { id: 'long', segments });
  const context = buildContext(h.db, { meetingId: 'long', question: 'What is blocking the kubernetes migration?' });
  assert.ok(context.length <= CONTEXT_BUDGET, `context is ${context.length} characters`);
  assert.ok(context.includes('The kubernetes migration is blocked on the storage driver.'));
});

test('context across 200 meetings stays within the budget and finds a matching line in an old meeting', () => {
  const { h } = setup();
  for (let i = 0; i < 200; i++) {
    const day = String((i % 28) + 1).padStart(2, '0');
    const month = String(Math.floor(i / 28) + 1).padStart(2, '0');
    seedMeeting(h.db, { id: `m${i}`, title: `Meeting ${i}`, startedAt: `2026-${month}-${day}T10:00:00Z` });
  }
  h.db.prepare("UPDATE segments SET text = 'The vendor quoted forty thousand dollars for the kubernetes migration.' WHERE meeting_id = 'm3' AND idx = 1").run();
  const context = buildContext(h.db, { question: 'How much was the kubernetes migration quote?' });
  assert.ok(context.length <= CONTEXT_BUDGET, `context is ${context.length} characters`);
  assert.ok(context.includes('forty thousand dollars'));
  assert.ok(context.includes('Meeting 199'), 'the most recent meeting summary is included');
  assert.ok(!context.includes('"Meeting 100"'), 'only the 40 most recent summaries are included');
});

test('context with no meetings says so instead of being empty', () => {
  const { h } = setup();
  assert.match(buildContext(h.db, { question: 'anything' }), /no meetings/i);
});

test('posting a question streams the answer and stores both messages', async () => {
  const { h, call, json, events } = setup();
  seedMeeting(h.db, { id: 'a' });
  const chat = await (await call('/chats', json('POST', { meetingId: 'a' }))).json();
  const res = await call(`/chats/${chat.id}/messages`, json('POST', { content: 'What are the next steps?' }));
  assert.match(res.headers.get('content-type')!, /text\/event-stream/);
  assert.deepEqual(await events(res), [{ delta: 'The ans' }, { delta: 'wer.' }, { done: true }]);
  const saved = await (await call(`/chats/${chat.id}`)).json();
  assert.deepEqual(saved.messages.map((m: any) => [m.role, m.content]), [['user', 'What are the next steps?'], ['assistant', 'The answer.']]);
  assert.equal(saved.title, 'What are the next steps?');
  assert.ok(h.calls.stream[0].prompt.includes('They discussed the routing service.'));
});

test('a follow-up question sends the earlier exchange to the AI', async () => {
  const { h, call, json } = setup();
  seedMeeting(h.db, { id: 'a' });
  const chat = await (await call('/chats', json('POST', { meetingId: 'a' }))).json();
  await (await call(`/chats/${chat.id}/messages`, json('POST', { content: 'First question' }))).text();
  await (await call(`/chats/${chat.id}/messages`, json('POST', { content: 'And then?' }))).text();
  const prompt = h.calls.stream[1].prompt;
  assert.ok(prompt.includes('First question') && prompt.includes('The answer.') && prompt.includes('And then?'));
});

test('running a skill puts its instructions in front of the question', async () => {
  const { h, call, json } = setup();
  seedMeeting(h.db, { id: 'a' });
  const chat = await (await call('/chats', json('POST', { meetingId: 'a' }))).json();
  await (await call(`/chats/${chat.id}/messages`, json('POST', { content: '', skill: 'follow-up-email' }))).text();
  const email = BUILTIN_SKILLS.find((s) => s.slug === 'follow-up-email')!;
  assert.ok(h.calls.stream[0].prompt.includes(email.prompt));
  const saved = await (await call(`/chats/${chat.id}`)).json();
  assert.equal(saved.messages[0].content, '/follow-up-email');
});

test('when the AI fails the stream reports the error and no answer is stored', async () => {
  const { h, call, json, events } = setup();
  seedMeeting(h.db, { id: 'a' });
  const chat = await (await call('/chats', json('POST', { meetingId: 'a' }))).json();
  h.failAi('Usage limit reached');
  const res = await call(`/chats/${chat.id}/messages`, json('POST', { content: 'Hello?' }));
  assert.deepEqual(await events(res), [{ error: 'Usage limit reached' }]);
  const saved = await (await call(`/chats/${chat.id}`)).json();
  assert.deepEqual(saved.messages.map((m: any) => m.role), ['user']);
});

test('chat requests for things that do not exist are refused', async () => {
  const { call, json } = setup();
  assert.equal((await call('/chats', json('POST', { meetingId: 'nope' }))).status, 404);
  assert.equal((await call('/chats/nope/messages', json('POST', { content: 'hi' }))).status, 404);
  const chat = await (await call('/chats', json('POST', {}))).json();
  assert.equal((await call(`/chats/${chat.id}/messages`, json('POST', { content: '   ' }))).status, 400);
  assert.equal((await call(`/chats/${chat.id}/messages`, json('POST', { content: 'x', skill: 'no-such-skill' }))).status, 400);
});

test('chats are listed per meeting, newest first, and can be deleted', async () => {
  const { h, call, json } = setup();
  seedMeeting(h.db, { id: 'a' });
  const one = await (await call('/chats', json('POST', { meetingId: 'a' }))).json();
  await (await call(`/chats/${one.id}/messages`, json('POST', { content: 'About this meeting' }))).text();
  const all = await (await call('/chats', json('POST', {}))).json();
  await (await call(`/chats/${all.id}/messages`, json('POST', { content: 'About everything' }))).text();
  assert.deepEqual((await (await call('/chats?meetingId=a')).json()).map((c: any) => c.title), ['About this meeting']);
  assert.deepEqual((await (await call('/chats')).json()).map((c: any) => c.title), ['About everything']);
  assert.equal((await call(`/chats/${one.id}`, { method: 'DELETE' })).status, 200);
  assert.deepEqual(await (await call('/chats?meetingId=a')).json(), []);
});

test('the ten built-in skills are seeded once', () => {
  const { h } = setup();
  seedSkills(h.db);
  const slugs = (h.db.prepare('SELECT slug FROM skills ORDER BY slug').all() as any[]).map((r) => r.slug);
  assert.deepEqual(slugs, ['blind-spots', 'detailed-notes', 'follow-up-email', 'interview-writeup', 'leadership-coach', 'my-todos', 'sharper-questions', 'since-last-time', 'tldr', 'weekly-recap']);
});

test('own skills can be created, edited and deleted; built-in skills cannot be deleted', async () => {
  const { call, json } = setup();
  const created = await (await call('/skills', json('POST', { name: 'Risk check', description: 'List the risks', prompt: 'List every risk raised.', scope: 'meeting' }))).json();
  assert.equal(created.slug, 'risk-check');
  assert.equal(created.builtin, false);
  assert.equal((await call('/skills', json('POST', { name: 'Risk check', description: '', prompt: 'x' }))).status, 400);
  assert.equal((await call('/skills', json('POST', { name: 'No prompt', description: '', prompt: ' ' }))).status, 400);
  await call(`/skills/${created.id}`, json('PATCH', { prompt: 'List every risk and who raised it.' }));
  const list = await (await call('/skills')).json();
  assert.equal(list.find((s: any) => s.slug === 'risk-check').prompt, 'List every risk and who raised it.');
  assert.equal(list.length, 11);
  const builtin = list.find((s: any) => s.slug === 'tldr');
  assert.equal((await call(`/skills/${builtin.id}`, { method: 'DELETE' })).status, 400);
  assert.equal((await call(`/skills/${created.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await (await call('/skills')).json()).length, 10);
});
