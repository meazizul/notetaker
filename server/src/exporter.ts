import { formatTime, formatTranscript } from './ai/report.ts';
import type { Meeting } from './types.ts';
import { sourceLabel } from './sources.ts';


export function exportFileName(meeting: Meeting, ext: string): string {
  const safe = meeting.title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim() || 'meeting';
  return `${safe}.${ext}`;
}

export function exportTranscript(meeting: Meeting): string {
  return formatTranscript(meeting.segments, meeting.speakers);
}

export function exportMarkdown(meeting: Meeting): string {
  const names = new Map(meeting.speakers.map((s) => [s.key, s.name]));
  const when = new Date(meeting.startedAt);
  const date = Number.isNaN(when.getTime()) ? meeting.startedAt : when.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  const lines: string[] = [`# ${meeting.title}`, '', `${date} · ${sourceLabel(meeting.source)} · ${formatTime(meeting.duration)} · ${meeting.speakers.map((s) => s.name).join(', ')}`, ''];
  const r = meeting.report;
  if (r) {
    lines.push('## Summary', '', r.summary, '');
    if (r.actionItems.length) {
      lines.push('## Action items', '');
      for (const a of r.actionItems) lines.push(`- [ ] ${a.text}${a.at === null ? '' : ` (${formatTime(a.at)})`}`);
      lines.push('');
    }
    if (r.keyPoints.length) {
      lines.push('## Key discussion points', '');
      for (const k of r.keyPoints) lines.push(`### ${k.title} (${formatTime(k.at)})`, '', k.text, '');
    }
    if (r.interview) {
      lines.push('## Interview notes', '');
      if (r.interview.strengths.length) lines.push('**Strengths**', '', ...r.interview.strengths.map((s) => `- ${s}`), '');
      if (r.interview.concerns.length) lines.push('**Concerns**', '', ...r.interview.concerns.map((s) => `- ${s}`), '');
      for (const q of r.interview.questions) lines.push(`**${q.question}** (${formatTime(q.at)})`, '', q.answer, '');
      if (r.interview.recommendation) lines.push('**Overall impression**', '', r.interview.recommendation, '');
    }
    if (r.chapters.length > 1) {
      lines.push('## Chapters', '');
      for (const c of r.chapters) lines.push(`- ${formatTime(c.start)} ${c.title}: ${c.summary}`);
      lines.push('');
    }
  }
  if (meeting.notes.trim()) lines.push('## My notes', '', meeting.notes.trim(), '');
  lines.push('## Transcript', '');
  for (const s of meeting.segments) lines.push(`**${names.get(s.speaker) ?? s.speaker}** (${formatTime(s.start)}): ${s.text}`, '');
  return lines.join('\n');
}
