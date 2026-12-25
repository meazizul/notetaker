import { existsSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import type { AiProvider } from './ai/provider.ts';
import { generateReport } from './ai/report.ts';
import { mergeTracks } from './merge.ts';
import { computeMetrics } from './metrics.ts';
import { getMeeting, getSettings, getSpeakers, isTitleEdited, replaceSegments, saveSpeaker, updateMeeting } from './store.ts';
import type { RawSegment, Segment } from './types.ts';

export type PipelineDeps = {
  db: Db;
  ai: AiProvider;
  config: Config;
  transcribe(file: string, workDir: string, language: string): Promise<RawSegment[]>;
  diarize(file: string, segments: RawSegment[]): Promise<{ speaker: string; seg: RawSegment }[]>;
  mix(inputs: string[], output: string): Promise<void>;
  /** Stores two tracks in one file, left and right. */
  stereo(left: string, right: string, output: string): Promise<void>;
  /** Writes the left and right channels of a stereo file as two files. */
  split(input: string, left: string, right: string): Promise<void>;
  duration(file: string): Promise<number>;
};

/** A failure with a message written for the owner. */
export class PipelineFailure extends Error {}

const UNNAMED = /^Speaker \d+$/;
const REWRITE_NOTE = 'The report could not be rewritten';

export function createPipeline(deps: PipelineDeps) {
  const { db, config } = deps;

  async function transcribeMeeting(id: string, dir: string): Promise<Segment[]> {
    const settings = getSettings(db);
    const work = (name: string) => join(dir, `work-${name}`);
    const mePath = join(dir, 'me.wav');
    const othersPath = join(dir, 'others.wav');
    const keptTracks = join(dir, 'tracks.m4a');
    // Transcribing again: the raw tracks are gone, so bring them back from the copy kept for this purpose.
    if (!existsSync(mePath) && !existsSync(othersPath) && existsSync(keptTracks)) await deps.split(keptTracks, mePath, othersPath);
    const files = readdirSync(dir);
    const source = files.find((f) => f.startsWith('source.'))
      ?? (!files.includes('me.wav') && !files.includes('others.wav') && files.includes('audio.m4a') ? 'audio.m4a' : undefined);
    const warnings: string[] = [];
    let segments: Segment[];
    let durationFile: string;

    if (source) {
      durationFile = join(dir, source);
      const lines = await deps.transcribe(durationFile, work('source'), settings.language);
      segments = mergeTracks([], await deps.diarize(durationFile, lines));
    } else {
      const me = existsSync(mePath) ? await deps.transcribe(mePath, work('me'), settings.language) : [];
      const others = existsSync(othersPath) ? await deps.transcribe(othersPath, work('others'), settings.language) : [];
      if (me.length === 0 && others.length > 0) warnings.push('Your microphone track was silent.');
      if (others.length === 0 && me.length > 0) warnings.push("The other participants' track was silent.");
      segments = mergeTracks(me, await deps.diarize(othersPath, others));
      durationFile = existsSync(othersPath) ? othersPath : mePath;
    }
    if (segments.length === 0) throw new PipelineFailure('No speech was detected in this recording.');

    const lastEnd = segments[segments.length - 1].end;
    const duration = Math.max(await deps.duration(durationFile).catch(() => 0), lastEnd);
    const known = new Set(getSpeakers(db, id).map((s) => s.key));
    for (const key of new Set(segments.map((s) => s.speaker))) {
      if (known.has(key)) continue;
      // One track holds every voice of an uploaded file, so its label must not read as one person.
      const name = key === 'me' ? settings.ownerName : source ? 'All speakers' : `Speaker ${key.replace(/\D/g, '') || '1'}`;
      saveSpeaker(db, id, { key, name, isOwner: key === 'me' });
    }
    replaceSegments(db, id, segments);
    updateMeeting(db, id, { duration, warnings });
    return segments;
  }

  async function mixAudio(dir: string): Promise<void> {
    const output = join(dir, 'audio.m4a');
    const tracks = join(dir, 'tracks.m4a');
    const raw = readdirSync(dir).filter((f) => f === 'me.wav' || f === 'others.wav' || f.startsWith('source.')).sort().map((f) => join(dir, f));
    if (raw.length === 0) return;
    // Each file is written under a temporary name first, so a crash cannot leave a half-written file that looks finished.
    if (!existsSync(output)) {
      const partial = join(dir, 'partial-audio.m4a');
      await deps.mix(raw, partial);
      renameSync(partial, output);
    }
    const [me, others] = [join(dir, 'me.wav'), join(dir, 'others.wav')];
    if (!existsSync(tracks) && existsSync(me) && existsSync(others)) {
      const partial = join(dir, 'partial-tracks.m4a');
      await deps.stereo(me, others, partial);
      renameSync(partial, tracks);
    }
    for (const input of raw) rmSync(input, { force: true });
  }

  async function analyse(id: string): Promise<void> {
    const meeting = getMeeting(db, id)!;
    const report = await generateReport(deps.ai, {
      segments: meeting.segments, speakers: meeting.speakers, template: meeting.template,
      duration: meeting.duration, model: getSettings(db).model,
    });
    for (const guess of report.speakerNames ?? []) {
      const speaker = meeting.speakers.find((s) => s.key === guess.key);
      if (speaker && !speaker.isOwner && UNNAMED.test(speaker.name)) saveSpeaker(db, id, { ...speaker, name: guess.name });
    }
    delete report.speakerNames;
    const metrics = computeMetrics(meeting.segments, report.chapters, meeting.duration);
    const warnings = meeting.warnings.filter((w) => !w.startsWith(REWRITE_NOTE));
    updateMeeting(db, id, { report, metrics, warnings, ...(isTitleEdited(db, id) ? {} : { title: report.title }) });
  }

  return {
    /** Moves a meeting forward from wherever it stopped until it is ready or failed. */
    async process(id: string): Promise<void> {
      const meeting = getMeeting(db, id);
      if (!meeting || meeting.status === 'ready') return;
      const dir = join(config.meetingsDir, id);
      try {
        if (meeting.segments.length === 0) {
          updateMeeting(db, id, { status: 'transcribing', error: null });
          await transcribeMeeting(id, dir);
        }
        await mixAudio(dir);
        updateMeeting(db, id, { status: 'analyzing', error: null });
        await analyse(id);
        updateMeeting(db, id, { status: 'ready', error: null });
      } catch (e) {
        const message = (e instanceof Error ? e.message : String(e)) || 'Something went wrong while processing this recording.';
        const current = getMeeting(db, id);
        if (current?.report && current.segments.length > 0) {
          // A finished report was being rewritten (new template, or "write again"). Keep showing the one we have.
          const warnings = [...current.warnings.filter((w) => !w.startsWith(REWRITE_NOTE)), `${REWRITE_NOTE}: ${message} This is the earlier version.`];
          updateMeeting(db, id, { status: 'ready', error: null, template: current.report.interview ? 'interview' : 'recap', warnings });
        } else {
          updateMeeting(db, id, { status: 'failed', error: message });
        }
      }
    },
  };
}
