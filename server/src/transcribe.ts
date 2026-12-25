import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { PCM_RATE, readPcm, run, writeWav } from './audio.ts';
import type { RawSegment } from './types.ts';

export type Region = { start: number; end: number };

const FRAME_SECONDS = 0.03;
const MIN_PEAK_DB = -50;   // quieter than this is treated as no speech at all
const MIN_RANGE_DB = 15;   // speech rises and falls far more than this; a fan, hum or hiss does not
const JOIN_GAP = 1.0;      // pauses shorter than this stay inside one region
const MIN_REGION = 0.3;
const PAD = 0.15;

/** Finds the stretches of a track that contain sound loud enough to be speech. */
export function detectSpeechRegions(pcm: Int16Array, rate: number): Region[] {
  const frame = Math.round(rate * FRAME_SECONDS);
  const frames = Math.floor(pcm.length / frame);
  if (frames === 0) return [];
  const db = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let i = f * frame, e = i + frame; i < e; i++) sum += pcm[i] * pcm[i];
    const rms = Math.sqrt(sum / frame);
    db[f] = rms > 0 ? Math.max(-100, 20 * Math.log10(rms / 32768)) : -100;
  }
  const sorted = Float32Array.from(db).sort();
  const peak = sorted[Math.min(frames - 1, Math.floor(frames * 0.999))];
  const floor = sorted[Math.floor(frames * 0.1)];
  if (peak < MIN_PEAK_DB || peak - floor < MIN_RANGE_DB) return [];
  const threshold = Math.min(peak - 6, Math.max(floor + 10, peak - 35));

  const runs: Region[] = [];
  let open = -1;
  for (let f = 0; f <= frames; f++) {
    const loud = f < frames && db[f] > threshold;
    if (loud && open < 0) open = f;
    if (!loud && open >= 0) {
      runs.push({ start: open * FRAME_SECONDS, end: f * FRAME_SECONDS });
      open = -1;
    }
  }
  const joined: Region[] = [];
  for (const r of runs) {
    const last = joined[joined.length - 1];
    if (last && r.start - last.end < JOIN_GAP) {
      last.end = r.end;
    } else joined.push({ ...r });
  }
  const total = pcm.length / rate;
  return joined
    .filter((r) => r.end - r.start >= MIN_REGION)
    .map((r) => ({ start: Math.max(0, r.start - PAD), end: Math.min(total, r.end + PAD) }));
}

const NON_SPEECH = /^[\[(*♪].*[\])*♪]$|^[♪\s.]*$/;

export function parseWhisperJson(json: string, offset = 0): RawSegment[] {
  const data = JSON.parse(json) as { transcription?: { offsets: { from: number; to: number }; text: string }[] };
  const out: RawSegment[] = [];
  for (const t of data.transcription ?? []) {
    const text = t.text.trim();
    if (!text || NON_SPEECH.test(text)) continue;
    // A few words stamped across many seconds is what Whisper makes up when it is given noise.
    if (text.split(/\s+/).length <= 3 && t.offsets.to - t.offsets.from > 10_000) continue;
    out.push({ start: round3(offset + t.offsets.from / 1000), end: round3(offset + t.offsets.to / 1000), text });
  }
  return out;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

export type TranscribeOptions = { ffmpeg: string; whisperCli: string; model: string; language: string; workDir: string };

/** Transcribes one track. Returns [] when the track has no speech. */
export async function transcribe(file: string, o: TranscribeOptions): Promise<RawSegment[]> {
  const pcm = await readPcm(o.ffmpeg, file);
  const regions = detectSpeechRegions(pcm, PCM_RATE);
  if (regions.length === 0) return [];

  rmSync(o.workDir, { recursive: true, force: true });
  mkdirSync(o.workDir, { recursive: true });
  const minSamples = Math.round(PCM_RATE * 1.2); // whisper skips clips under one second
  const chunks = regions.map((r, i) => {
    const slice = pcm.subarray(Math.floor(r.start * PCM_RATE), Math.ceil(r.end * PCM_RATE));
    const padded = slice.length >= minSamples ? slice : (() => { const p = new Int16Array(minSamples); p.set(slice); return p; })();
    const path = join(o.workDir, `chunk-${String(i).padStart(5, '0')}.wav`);
    writeWav(path, padded);
    return { path, region: r };
  });

  const whisper = async (paths: string[], language: string) => {
    for (let i = 0; i < paths.length; i += 200) {
      await run(o.whisperCli, ['-m', o.model, '-l', language, '-sns', '-oj', '-np', ...paths.slice(i, i + 200)]);
    }
  };

  try {
    let language = o.language;
    let rest = chunks;
    if (language === 'auto') {
      // Detect the language once, on the longest region, so short replies are not misread as another language.
      const longest = chunks.reduce((a, b) => (b.region.end - b.region.start > a.region.end - a.region.start ? b : a));
      await whisper([longest.path], 'auto');
      language = (JSON.parse(readFileSync(longest.path + '.json', 'utf8')).result?.language as string) || 'auto';
      rest = chunks.filter((c) => c !== longest);
    }
    if (rest.length) await whisper(rest.map((c) => c.path), language);

    const out: RawSegment[] = [];
    for (const c of chunks) {
      for (const s of parseWhisperJson(readFileSync(c.path + '.json', 'utf8'), c.region.start)) {
        out.push({ ...s, end: Math.min(s.end, c.region.end) });
      }
    }
    return out.filter((s) => s.end > s.start);
  } finally {
    rmSync(o.workDir, { recursive: true, force: true });
  }
}
