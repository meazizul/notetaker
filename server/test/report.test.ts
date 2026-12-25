import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AiError, type AiProvider } from '../src/ai/provider.ts';
import { claudeCli } from '../src/ai/claudeCli.ts';
import { formatTranscript, generateReport } from '../src/ai/report.ts';
import type { ReportContent, Segment, Speaker } from '../src/types.ts';

const speakers: Speaker[] = [{ key: 'me', name: 'Jordan', isOwner: true }, { key: 's1', name: 'Priya', isOwner: false }];
const segs: Segment[] = [
  { idx: 0, speaker: 'me', start: 0, end: 5, text: 'Tell me about your role.' },
  { idx: 1, speaker: 's1', start: 65, end: 70, text: 'I lead a team.' },
];
const raw: ReportContent = {
  title: '  Interview with Priya ',
  summary: 'Summary.',
  actionItems: [{ text: 'Send exercise', owner: 'Jordan', at: 999 }, { text: '  ', owner: null, at: null }],
  keyPoints: [{ title: 'Late', at: 80, text: 'x' }, { title: 'Early', at: -4, text: 'y' }],
  chapters: [
    { title: 'Second', start: 40, end: 500, summary: 'b', sentiment: 140 },
    { title: 'First', start: 3, end: 30, summary: 'a', sentiment: -5 },
  ],
  highlights: [{ at: 70, text: 'h2' }, { at: 10, text: 'h1' }],
  interview: { strengths: ['s'], concerns: [], questions: [], recommendation: 'r' },
};

function fake(result: unknown = raw) {
  const calls: { system: string; prompt: string }[] = [];
  const ai: AiProvider = {
    async json(o) { calls.push(o); return (typeof result === 'function' ? (result as any)(o, calls.length) : structuredClone(result)) as any; },
    async stream() { return ''; },
  };
  return { ai, calls };
}

test('formatTranscript writes one "[m:ss] Name: text" line per segment', () => {
  assert.equal(formatTranscript(segs, speakers), '[0:00] Jordan: Tell me about your role.\n[1:05] Priya: I lead a team.');
});

test('formatTranscript uses h:mm:ss past the first hour', () => {
  assert.equal(formatTranscript([{ ...segs[0], start: 3725 }], speakers), '[1:02:05] Jordan: Tell me about your role.');
});

test('generateReport clamps timestamps to the meeting length', async () => {
  const r = await generateReport(fake().ai, { segments: segs, speakers, template: 'recap', duration: 100 });
  assert.equal(r.actionItems[0].at, 100);
  assert.deepEqual(r.keyPoints.map((k) => k.at), [0, 80]);
});

test('generateReport sorts chapters and makes them cover the meeting without gaps', async () => {
  const r = await generateReport(fake().ai, { segments: segs, speakers, template: 'recap', duration: 100 });
  assert.deepEqual(r.chapters.map((c) => [c.title, c.start, c.end]), [['First', 0, 40], ['Second', 40, 100]]);
});

test('generateReport clamps sentiment to 0-100', async () => {
  const r = await generateReport(fake().ai, { segments: segs, speakers, template: 'recap', duration: 100 });
  assert.deepEqual(r.chapters.map((c) => c.sentiment), [0, 100]);
});

test('generateReport trims text, drops blank items and sorts highlights', async () => {
  const r = await generateReport(fake().ai, { segments: segs, speakers, template: 'recap', duration: 100 });
  assert.equal(r.title, 'Interview with Priya');
  assert.equal(r.actionItems.length, 1);
  assert.deepEqual(r.highlights.map((h) => h.text), ['h1', 'h2']);
});

test('generateReport keeps interview notes only for the interview template', async () => {
  const recap = await generateReport(fake().ai, { segments: segs, speakers, template: 'recap', duration: 100 });
  const interview = await generateReport(fake().ai, { segments: segs, speakers, template: 'interview', duration: 100 });
  assert.equal(recap.interview, undefined);
  assert.equal(interview.interview!.recommendation, 'r');
});

test('generateReport sends the transcript and speaker names to the AI', async () => {
  const f = fake();
  await generateReport(f.ai, { segments: segs, speakers, template: 'recap', duration: 100 });
  assert.equal(f.calls.length, 1);
  assert.ok(f.calls[0].prompt.includes('[65] Priya: I lead a team.'), 'the AI sees times in seconds');
});

test('a 300,000-character transcript is summarised in 5 parts before the final report', async () => {
  const text = 'x'.repeat(88); // "[0] Jordan: " is 12 chars; with the newline each line is 101 chars
  const many: Segment[] = Array.from({ length: 2970 }, (_, i) => ({ idx: i, speaker: 'me', start: 0, end: 1, text }));
  const length = formatTranscript(many, speakers, { seconds: true }).length;
  assert.ok(length > 299_000 && length <= 300_000, `transcript is ${length} characters`);
  const f = fake((o: { prompt: string }, n: number) => (n <= 5 ? { notes: `notes for part ${n}` } : structuredClone(raw)));
  const r = await generateReport(f.ai, { segments: many, speakers, template: 'recap', duration: 100 });
  assert.equal(f.calls.length, 6);
  assert.ok(f.calls[5].prompt.includes('notes for part 1') && f.calls[5].prompt.includes('notes for part 5'));
  assert.ok(!f.calls[5].prompt.includes(text), 'the final call works from notes, not the raw transcript');
  assert.equal(r.title, 'Interview with Priya');
});

test('an AI failure surfaces as AiError', async () => {
  const ai: AiProvider = { async json() { throw new AiError('Claude is not signed in'); }, async stream() { return ''; } };
  await assert.rejects(generateReport(ai, { segments: segs, speakers, template: 'recap', duration: 100 }), (e: any) => e instanceof AiError && /not signed in/.test(e.message));
});

function stubClaude(script: string): string {
  const path = join(mkdtempSync(join(tmpdir(), 'nt-claude-')), 'claude');
  writeFileSync(path, `#!/bin/sh\ncat > /dev/null\n${script}\n`);
  chmodSync(path, 0o755);
  return path;
}

test('claudeCli.json returns the structured output', async () => {
  const ai = claudeCli({ command: stubClaude(`echo '{"is_error":false,"result":"ok","structured_output":{"a":1}}'`) });
  assert.deepEqual(await ai.json({ system: 's', prompt: 'p', schema: {} }), { a: 1 });
});

test('claudeCli.json throws AiError when the command reports an error', async () => {
  const ai = claudeCli({ command: stubClaude(`echo '{"is_error":true,"result":"Invalid API key · Please run /login"}'`) });
  await assert.rejects(ai.json({ system: 's', prompt: 'p', schema: {} }), (e: any) => e instanceof AiError && /login/.test(e.message));
});

test('claudeCli.json throws AiError when the command exits with a failure', async () => {
  const ai = claudeCli({ command: stubClaude(`echo "boom" >&2; exit 3`) });
  await assert.rejects(ai.json({ system: 's', prompt: 'p', schema: {} }), AiError);
});

test('claudeCli.json throws AiError when the reply is not the requested structure', async () => {
  const ai = claudeCli({ command: stubClaude(`echo '{"is_error":false,"result":"Sorry, I cannot do that."}'`) });
  await assert.rejects(ai.json({ system: 's', prompt: 'p', schema: {} }), AiError);
});

test('claudeCli.stream forwards text as it arrives and returns the full answer', async () => {
  const lines = [
    '{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"Hel"}}}',
    '{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"lo"}}}',
    '{"type":"result","is_error":false,"result":"Hello"}',
  ];
  const ai = claudeCli({ command: stubClaude(lines.map((l) => `echo '${l}'`).join('\n')) });
  const seen: string[] = [];
  assert.equal(await ai.stream({ system: 's', prompt: 'p' }, (t) => seen.push(t)), 'Hello');
  assert.deepEqual(seen, ['Hel', 'lo']);
});

test('claudeCli.stream throws AiError when the result is an error', async () => {
  const ai = claudeCli({ command: stubClaude(`echo '{"type":"result","is_error":true,"result":"Usage limit reached"}'`) });
  await assert.rejects(ai.stream({ system: 's', prompt: 'p' }, () => {}), (e: any) => e instanceof AiError && /limit/.test(e.message));
});

test('claudeCli gives up on a call that never answers', async () => {
  const ai = claudeCli({ command: stubClaude('sleep 5'), timeoutMs: 200 });
  const started = Date.now();
  await assert.rejects(ai.json({ system: 's', prompt: 'p', schema: {} }), (e: any) => e instanceof AiError && /did not answer/.test(e.message));
  assert.ok(Date.now() - started < 2500);
});

test('generateReport tells the AI that the other side of a call can be several people under one label', async () => {
  const f = fake();
  await generateReport(f.ai, { segments: segs, speakers: [{ key: 'me', name: 'Jordan', isOwner: true }, { key: 's1', name: 'Speaker 1', isOwner: false }], template: 'recap', duration: 100 });
  assert.match(f.calls[0].prompt, /s1 = everyone on the other side of the call/);
  assert.match(f.calls[0].prompt, /may be more than one person/);
});

test('generateReport tells the AI when a recording has every voice under one label', async () => {
  const f = fake();
  await generateReport(f.ai, { segments: segs.map((s) => ({ ...s, speaker: 's1' })), speakers: [{ key: 's1', name: 'All speakers', isOwner: false }], template: 'recap', duration: 100 });
  assert.match(f.calls[0].prompt, /s1 = every voice in this recording/);
});
