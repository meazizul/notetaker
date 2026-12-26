import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureDirs, loadConfig, type Config } from '../src/config.ts';
import { openDb, type Db } from '../src/db.ts';
import type { AiProvider } from '../src/ai/provider.ts';
import type { PipelineDeps } from '../src/pipeline.ts';
import type { RawSegment, ReportContent } from '../src/types.ts';

export const REPORT: ReportContent = {
  title: 'Interview with Priya',
  summary: 'They discussed the routing service.',
  actionItems: [{ text: 'Jordan will send the exercise by Friday.', owner: 'Jordan', at: 20 }],
  keyPoints: [{ title: 'Current role', at: 0, text: 'Priya leads a team of four.' }],
  chapters: [{ title: 'Whole meeting', start: 0, end: 60, summary: 'Everything.', sentiment: 80 }],
  highlights: [{ at: 5, text: 'Cut routing time to six minutes.' }],
  speakerNames: [{ key: 's1', name: 'Priya' }],
};

export function tempConfig(): Config {
  const config = loadConfig({ TAKEYOURNOTES_DATA_DIR: mkdtempSync(join(tmpdir(), 'nt-data-')) });
  ensureDirs(config);
  return config;
}

export type Harness = {
  config: Config;
  db: Db;
  deps: PipelineDeps;
  calls: { transcribe: string[]; ai: number; mix: string[][]; stereo: string[][]; split: string[]; stream: { system: string; prompt: string }[] };
  tracks: Record<string, RawSegment[]>;
  failAi: (message: string | null) => void;
};

/** A pipeline wired to fakes: transcription returns canned lines per file name, the AI returns REPORT. */
export function harness(): Harness {
  const config = tempConfig();
  const db = openDb(':memory:');
  const calls = { transcribe: [] as string[], ai: 0, mix: [] as string[][], stereo: [] as string[][], split: [] as string[], stream: [] as { system: string; prompt: string }[] };
  const tracks: Record<string, RawSegment[]> = {
    'me.wav': [{ start: 0, end: 4, text: 'Tell me about your role.' }, { start: 20, end: 24, text: 'I will send the exercise by Friday.' }],
    'others.wav': [{ start: 5, end: 15, text: 'I lead a team of four.' }],
    'source.mp3': [{ start: 1, end: 9, text: 'This is an uploaded recording.' }],
  };
  let aiFailure: string | null = null;
  const ai: AiProvider = {
    async json() {
      calls.ai++;
      if (aiFailure) { const { AiError } = await import('../src/ai/provider.ts'); throw new AiError(aiFailure); }
      return structuredClone(REPORT) as any;
    },
    async stream(o, onText) {
      calls.stream.push(o);
      if (aiFailure) { const { AiError } = await import('../src/ai/provider.ts'); throw new AiError(aiFailure); }
      onText('The ans'); onText('wer.');
      return 'The answer.';
    },
  };
  const deps: PipelineDeps = {
    db, ai, config,
    async transcribe(file) { const name = file.split('/').pop()!; calls.transcribe.push(name); return tracks[name] ?? []; },
    async diarize(_file, segments) { return segments.map((seg) => ({ speaker: 's1', seg })); },
    async mix(inputs, output) { calls.mix.push(inputs.map((i) => i.split('/').pop()!)); writeFileSync(output, 'm4a'); },
    async stereo(left, right, output) { calls.stereo.push([left, right].map((i) => i.split('/').pop()!)); writeFileSync(output, 'stereo'); },
    async split(input, left, right) { calls.split.push(input.split('/').pop()!); writeFileSync(left, 'wav'); writeFileSync(right, 'wav'); },
    async duration() { return 60; },
  };
  return { config, db, deps, calls, tracks, failAi: (m) => { aiFailure = m; } };
}

/** Writes a finished recorder session folder. */
export function writeSession(config: Config, id: string, options: { complete?: boolean; meta?: string } = {}): string {
  const dir = join(config.sessionsDir, id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'me.wav'), 'wav');
  writeFileSync(join(dir, 'others.wav'), 'wav');
  writeFileSync(join(dir, 'meta.json'), options.meta ?? JSON.stringify({ id, app: 'us.zoom.xos', startedAt: '2026-12-20T15:00:00Z', endedAt: '2026-12-20T15:01:00Z', tracks: ['me.wav', 'others.wav'] }));
  if (options.complete !== false) writeFileSync(join(dir, 'complete'), '');
  return dir;
}

import { insertMeeting, replaceSegments, saveSpeaker, updateMeeting } from '../src/store.ts';
import { computeMetrics } from '../src/metrics.ts';
import type { MeetingStatus, Segment } from '../src/types.ts';

export const SEGMENTS: Segment[] = [
  { idx: 0, speaker: 'me', start: 0, end: 4, text: 'Tell me about your role.' },
  { idx: 1, speaker: 's1', start: 5, end: 15, text: 'I lead a team of four on the routing service.' },
  { idx: 2, speaker: 'me', start: 20, end: 24, text: 'Um, I will send the exercise by Friday.' },
];

/** Inserts a meeting directly, already processed unless a status is given. */
export function seedMeeting(db: Db, o: { id: string; title?: string; status?: MeetingStatus; startedAt?: string; source?: string; segments?: Segment[]; error?: string }): void {
  const startedAt = o.startedAt ?? '2026-12-20T15:00:00Z';
  insertMeeting(db, { id: o.id, title: o.title ?? 'Interview with Priya', source: o.source ?? 'zoom', startedAt, endedAt: startedAt, duration: 60 });
  const status = o.status ?? 'ready';
  const segments = o.segments ?? SEGMENTS;
  if (status === 'ready' || status === 'analyzing' || o.segments) {
    replaceSegments(db, o.id, segments);
    saveSpeaker(db, o.id, { key: 'me', name: 'Jordan', isOwner: true });
    saveSpeaker(db, o.id, { key: 's1', name: 'Priya', isOwner: false });
  }
  if (status === 'ready') {
    const { speakerNames: _drop, ...report } = structuredClone(REPORT);
    updateMeeting(db, o.id, { report, metrics: computeMetrics(segments, report.chapters, 60) });
  }
  updateMeeting(db, o.id, { status, error: o.error ?? null });
}
