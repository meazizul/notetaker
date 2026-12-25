import type { AiProvider } from './provider.ts';
import type { Chapter, ReportContent, Segment, Speaker, Template } from '../types.ts';

export const TRANSCRIPT_BUDGET = 120_000;
export const PART_SIZE = 60_000;

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export function formatTranscript(segments: Segment[], speakers: Speaker[], options: { seconds?: boolean } = {}): string {
  const names = new Map(speakers.map((s) => [s.key, s.name]));
  return segments
    .map((s) => `[${options.seconds ? Math.floor(s.start) : formatTime(s.start)}] ${names.get(s.speaker) ?? s.speaker}: ${s.text}`)
    .join('\n');
}

/** Splits text into parts of at most `size` characters, breaking only between lines. */
export function splitLines(text: string, size: number): string[] {
  const parts: string[] = [];
  let current = '';
  for (const line of text.split('\n')) {
    if (current && current.length + 1 + line.length > size) {
      parts.push(current);
      current = line;
    } else current = current ? `${current}\n${line}` : line;
  }
  if (current) parts.push(current);
  return parts;
}

const str = { type: 'string' };
const num = { type: 'number' };
const obj = (properties: Record<string, object>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const list = (items: object) => ({ type: 'array', items });

const INTERVIEW_SCHEMA = obj({
  strengths: list(str),
  concerns: list(str),
  questions: list(obj({ question: str, at: num, answer: str })),
  recommendation: str,
});

function reportSchema(template: Template) {
  const fields: Record<string, object> = {
    title: str,
    summary: str,
    actionItems: list(obj({ text: str, owner: { type: ['string', 'null'] }, at: { type: ['number', 'null'] } })),
    keyPoints: list(obj({ title: str, at: num, text: str })),
    chapters: list(obj({ title: str, start: num, end: num, summary: str, sentiment: num })),
    highlights: list(obj({ at: num, text: str })),
    speakerNames: list(obj({ key: str, name: str })),
  };
  if (template === 'interview') fields.interview = INTERVIEW_SCHEMA;
  return obj(fields);
}

const SYSTEM = `You write meeting reports from transcripts for the person who recorded the meeting.
Times in the transcript are seconds from the start, in square brackets. Every time you return is a number of seconds taken from the transcript.
Write plainly and specifically: names, numbers and decisions from the conversation, no filler, no speculation beyond what was said.

Fields:
- title: a short specific title, at most 8 words (for an interview: "Interview with <candidate name>" plus the role if stated).
- summary: one or two short paragraphs covering what the meeting was about and what was decided.
- actionItems: every commitment someone made. "text" starts with the person's name and what they will do, including any deadline. "owner" is that person's name or null. "at" is when it was said.
- keyPoints: the main topics in order, each with a short title, the time it started, and two to four sentences of what was said.
- chapters: consecutive sections covering the whole meeting from 0 to the end. A short meeting can have one chapter; use roughly one per 3 to 8 minutes. "sentiment" is 0 to 100 for how positive the tone was in that section (50 is neutral).
- highlights: up to 6 moments worth replaying, each with a time and one sentence.
- speakerNames: for each label whose name is given as unknown, the real name if the conversation makes it clear (for example they are greeted by name). If several people share the label, give their names joined with 'and' (for example 'Maya and Tom'). Leave out any you cannot tell.`;

const INTERVIEW_EXTRA = `
This meeting is a job interview conducted by the owner. Also fill "interview":
- strengths: concrete strengths the candidate showed, each tied to something they said.
- concerns: gaps, risks or unanswered points.
- questions: each question the interviewer asked, when, and a faithful two-sentence summary of the answer.
- recommendation: a short, balanced read of the candidate based only on this conversation, stated as an impression for the interviewer to weigh, not a decision.`;

/** Says who each transcript label is, including when one label covers several people. */
export function describeSpeakers(speakers: Speaker[]): string {
  const hasOwner = speakers.some((s) => s.isOwner);
  const remote = speakers.filter((s) => !s.isOwner);
  return speakers
    .map((s) => {
      if (s.isOwner) return `${s.key} = ${s.name} (the owner, who recorded this)`;
      if (!hasOwner && remote.length === 1) {
        return `${s.key} = every voice in this recording. It is a single track, so all the people in it share this one label; work out who is saying what from the conversation itself and name people in your text where it is clear`;
      }
      if (remote.length === 1) {
        const known = /^Speaker \d+$/.test(s.name) ? 'name unknown' : `currently labelled "${s.name}"`;
        return `${s.key} = everyone on the other side of the call (${known}). This may be more than one person sharing the label; when it is, tell them apart from the conversation and never credit one person with what another said`;
      }
      return `${s.key} = ${s.name}${/^Speaker \d+$/.test(s.name) ? ' (name unknown)' : ''}`;
    })
    .join('; ');
}

export type ReportInput = { segments: Segment[]; speakers: Speaker[]; template: Template; duration: number; model?: string };

export async function generateReport(ai: AiProvider, input: ReportInput): Promise<ReportContent> {
  const { segments, speakers, template, duration, model } = input;
  const transcript = formatTranscript(segments, speakers, { seconds: true });
  const who = describeSpeakers(speakers);
  const header = `Meeting length: ${Math.round(duration)} seconds.\nSpeakers: ${who}.\n\n`;

  let body: string;
  if (transcript.length <= TRANSCRIPT_BUDGET) {
    body = `Transcript:\n${transcript}`;
  } else {
    const parts = splitLines(transcript, PART_SIZE);
    const notes: string[] = [];
    for (let i = 0; i < parts.length; i++) {
      const r = await ai.json<{ notes: string }>({
        system: 'You condense one part of a long meeting transcript into detailed notes. Keep every decision, commitment, number, name, question and answer, each with its time in seconds in square brackets as in the transcript. Keep who said what.',
        prompt: `${header}Part ${i + 1} of ${parts.length}:\n${parts[i]}`,
        schema: obj({ notes: str }),
        model,
      });
      notes.push(`Part ${i + 1} of ${parts.length}:\n${r.notes}`);
    }
    body = `The meeting was too long to include in full. Detailed notes on each consecutive part:\n\n${notes.join('\n\n')}`;
  }

  const raw = await ai.json<ReportContent>({
    system: SYSTEM + (template === 'interview' ? INTERVIEW_EXTRA : ''),
    prompt: header + body,
    schema: reportSchema(template),
    model,
  });
  return normalizeReport(raw, duration, template);
}

const clamp = (n: unknown, lo: number, hi: number) => Math.max(lo, Math.min(hi, Number.isFinite(Number(n)) ? Number(n) : lo));
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** Makes whatever the AI returned safe to store and display. */
export function normalizeReport(raw: ReportContent, duration: number, template: Template): ReportContent {
  const at = (n: unknown) => Math.round(clamp(n, 0, duration));

  const chapters: Chapter[] = arr<Chapter>(raw.chapters)
    .filter((c) => text(c.title))
    .map((c) => ({ title: text(c.title), start: at(c.start), end: at(c.end), summary: text(c.summary), sentiment: Math.round(clamp(c.sentiment, 0, 100)) }))
    .sort((a, b) => a.start - b.start);
  chapters.forEach((c, i) => {
    c.start = i === 0 ? 0 : chapters[i - 1].end;
    c.end = i === chapters.length - 1 ? Math.round(duration) : Math.max(c.start, chapters[i + 1].start);
  });

  const report: ReportContent = {
    title: text(raw.title) || 'Untitled meeting',
    summary: text(raw.summary),
    actionItems: arr<ReportContent['actionItems'][number]>(raw.actionItems)
      .filter((a) => text(a.text))
      .map((a) => ({ text: text(a.text), owner: text(a.owner) || null, at: a.at === null || a.at === undefined ? null : at(a.at) })),
    keyPoints: arr<ReportContent['keyPoints'][number]>(raw.keyPoints)
      .filter((k) => text(k.title) || text(k.text))
      .map((k) => ({ title: text(k.title), at: at(k.at), text: text(k.text) }))
      .sort((a, b) => a.at - b.at),
    chapters,
    highlights: arr<ReportContent['highlights'][number]>(raw.highlights)
      .filter((h) => text(h.text))
      .map((h) => ({ at: at(h.at), text: text(h.text) }))
      .sort((a, b) => a.at - b.at),
  };
  const names = arr<{ key: string; name: string }>(raw.speakerNames).filter((n) => text(n.key) && text(n.name)).map((n) => ({ key: text(n.key), name: text(n.name) }));
  if (names.length) report.speakerNames = names;
  if (template === 'interview' && raw.interview) {
    report.interview = {
      strengths: arr<string>(raw.interview.strengths).map(text).filter(Boolean),
      concerns: arr<string>(raw.interview.concerns).map(text).filter(Boolean),
      questions: arr<{ question: string; at: number; answer: string }>(raw.interview.questions)
        .filter((q) => text(q.question))
        .map((q) => ({ question: text(q.question), at: at(q.at), answer: text(q.answer) })),
      recommendation: text(raw.interview.recommendation),
    };
  }
  return report;
}
