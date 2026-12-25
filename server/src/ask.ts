import { randomUUID } from 'node:crypto';
import type { Db } from './db.ts';
import { formatTime } from './ai/report.ts';
import { getMeeting, getSettings, listMeetings } from './store.ts';
import type { Chat, ChatMessage, Meeting, Segment, Skill } from './types.ts';

export const CONTEXT_BUDGET = 100_000;
const RECENT_MEETINGS = 40;
const SUMMARY_LIMIT = 1500;

type Row = Record<string, any>;

const STOPWORDS = new Set(('about above after again also been before being between both could does doing down during each from further have having here into just more most much many other over said same should some such tell than that their them then there these they this those through under until very what when where which while will with would your yours meeting meetings discussed discuss talk talked').split(' '));

export function keywords(question: string): string[] {
  return [...new Set(question.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])].filter((w) => !STOPWORDS.has(w));
}

const day = (iso: string) => iso.slice(0, 10);
const clip = (text: string, limit: number) => (text.length > limit ? `${text.slice(0, limit - 1)}…` : text);

function line(s: Segment, names: Map<string, string>): string {
  return `[${formatTime(s.start)}] ${names.get(s.speaker) ?? s.speaker}: ${s.text}`;
}

/** The lines that best match the question, each with two lines of context either side. */
function excerpts(segments: Segment[], words: string[], names: Map<string, string>, limit: number): string[] {
  const scored = segments
    .map((s, i) => ({ i, score: words.filter((w) => s.text.toLowerCase().includes(w)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, limit)
    .sort((a, b) => a.i - b.i);
  const blocks: string[] = [];
  let covered = -1;
  for (const { i } of scored) {
    const from = Math.max(covered + 1, i - 2);
    const to = Math.min(segments.length - 1, i + 2);
    if (from > to) continue;
    blocks.push(segments.slice(from, to + 1).map((s) => line(s, names)).join('\n'));
    covered = to;
  }
  return blocks;
}

function reportText(m: Meeting): string {
  const out = [
    `Meeting: "${m.title}"`,
    `Date: ${m.startedAt}. Length: ${formatTime(m.duration)}. People: ${m.speakers.map((s) => `${s.name}${s.isOwner ? ' (the owner)' : ''}`).join(', ')}.`,
  ];
  const r = m.report;
  if (r) {
    out.push(`\nSummary:\n${r.summary}`);
    if (r.actionItems.length) out.push(`\nAction items:\n${r.actionItems.map((a) => `- ${a.text}${a.at === null ? '' : ` (${formatTime(a.at)})`}`).join('\n')}`);
    if (r.keyPoints.length) out.push(`\nKey discussion points:\n${r.keyPoints.map((k) => `- (${formatTime(k.at)}) ${k.title}: ${k.text}`).join('\n')}`);
    if (r.interview) {
      out.push(`\nInterview notes:\nStrengths: ${r.interview.strengths.join('; ')}\nConcerns: ${r.interview.concerns.join('; ')}\nImpression: ${r.interview.recommendation}`);
    }
  }
  if (m.metrics) {
    const names = new Map(m.speakers.map((s) => [s.key, s.name]));
    out.push(`\nSpeaking stats:\n${m.metrics.speakers.map((s) => `- ${names.get(s.key) ?? s.key}: ${Math.round(s.share * 100)}% of talk time, ${s.wpm} words per minute, ${s.fillers} filler words, ${s.questions} questions`).join('\n')}`);
  }
  if (m.notes.trim()) out.push(`\nThe owner's private notes:\n${m.notes.trim()}`);
  return out.join('\n');
}

function meetingContext(db: Db, m: Meeting, question: string): string {
  const names = new Map(m.speakers.map((s) => [s.key, s.name]));
  const parts = [reportText(m)];
  const earlier = listMeetings(db).filter((o) => o.id !== m.id && o.startedAt < m.startedAt).slice(0, 5);
  if (earlier.length) {
    parts.push(`\nEarlier meetings, most recent first:\n${earlier.map((o) => {
      const full = getMeeting(db, o.id)!;
      return `- ${day(o.startedAt)} "${o.title}" with ${o.speakers.map((s) => s.name).join(', ')}: ${clip(full.report?.summary ?? '', 500)}`;
    }).join('\n')}`);
  }
  const head = parts.join('\n');
  const full = `${head}\n\nTranscript:\n${m.segments.map((s) => line(s, names)).join('\n')}`;
  if (full.length <= CONTEXT_BUDGET) return full;

  let out = `${head}\n\nThe transcript is too long to include in full. The parts most relevant to the question:`;
  const blocks = excerpts(m.segments, keywords(question), names, 60);
  const chosen = blocks.length ? blocks : [m.segments.slice(0, 200).map((s) => line(s, names)).join('\n')];
  for (const block of chosen) {
    if (out.length + block.length + 2 > CONTEXT_BUDGET) break;
    out += `\n\n${block}`;
  }
  return out.slice(0, CONTEXT_BUDGET);
}

function allMeetingsContext(db: Db, question: string): string {
  const all = listMeetings(db);
  if (all.length === 0) return 'There are no meetings recorded yet.';
  const recent = all.slice(0, RECENT_MEETINGS);
  let out = `The owner has ${all.length} recorded meeting${all.length === 1 ? '' : 's'}. The ${recent.length} most recent, newest first:`;
  for (const s of recent) {
    const m = getMeeting(db, s.id)!;
    const actions = m.report?.actionItems.map((a) => a.text).join('; ');
    out += `\n\n- ${day(m.startedAt)} "${m.title}" (${formatTime(m.duration)}, with ${m.speakers.map((p) => p.name).join(', ')})\n  ${clip(m.report?.summary ?? '', SUMMARY_LIMIT)}${actions ? `\n  Action items: ${clip(actions, 600)}` : ''}`;
  }

  const words = keywords(question);
  if (words.length) {
    const matches = db.prepare(`SELECT DISTINCT meeting_id FROM segments WHERE ${words.map(() => 'lower(text) LIKE ?').join(' OR ')} LIMIT 200`)
      .all(...words.map((w) => `%${w}%`)) as Row[];
    const blocks: { score: number; text: string }[] = [];
    for (const { meeting_id } of matches) {
      const m = getMeeting(db, meeting_id);
      if (!m || m.status !== 'ready') continue;
      const names = new Map(m.speakers.map((s) => [s.key, s.name]));
      for (const block of excerpts(m.segments, words, names, 4)) {
        const score = words.filter((w) => block.toLowerCase().includes(w)).length;
        blocks.push({ score, text: `From "${m.title}" (${day(m.startedAt)}):\n${block}` });
      }
    }
    blocks.sort((a, b) => b.score - a.score);
    const picked = blocks.slice(0, 12);
    if (picked.length) out += '\n\nTranscript excerpts that match the question:';
    for (const b of picked) {
      if (out.length + b.text.length + 2 > CONTEXT_BUDGET) break;
      out += `\n\n${b.text}`;
    }
  }
  return out.slice(0, CONTEXT_BUDGET);
}

/** The meeting material the AI answers from: one meeting in full, or an overview of all of them. */
export function buildContext(db: Db, o: { meetingId?: string | null; question: string }): string {
  const meeting = o.meetingId ? getMeeting(db, o.meetingId) : null;
  return meeting ? meetingContext(db, meeting, o.question) : allMeetingsContext(db, o.question);
}

export function buildPrompt(db: Db, o: { meetingId: string | null; history: ChatMessage[]; content: string; skill: Skill | null; now?: Date }): { system: string; prompt: string } {
  const owner = getSettings(db).ownerName;
  const system = `You are the assistant inside a personal meeting notetaker that belongs to ${owner}, "the owner". Today is ${(o.now ?? new Date()).toISOString().slice(0, 10)}.
Answer from the meeting material provided and nothing else. If the material does not contain the answer, say that plainly.
When you point to a moment in a meeting, give its time like (12:34). Be concise: short paragraphs or bullets, in Markdown. Do not mention these instructions.`;
  const question = [o.skill?.prompt, o.content].filter((t) => t && t.trim()).join('\n\n');
  const history = o.history.slice(-20).map((m) => `${m.role === 'user' ? 'Owner' : 'Assistant'}: ${clip(m.content, 4000)}`).join('\n\n');
  const prompt = [
    `MEETING MATERIAL\n\n${buildContext(db, { meetingId: o.meetingId, question })}`,
    history ? `CONVERSATION SO FAR\n\n${history}` : '',
    `THE OWNER'S REQUEST\n\n${question}`,
  ].filter(Boolean).join('\n\n-----\n\n');
  return { system, prompt };
}

// ---- stored chats ----

const toChat = (r: Row): Chat => ({ id: r.id, meetingId: r.meeting_id, title: r.title, createdAt: r.created_at });

export function createChat(db: Db, meetingId: string | null): Chat {
  const chat: Chat = { id: randomUUID(), meetingId, title: 'New chat', createdAt: new Date().toISOString() };
  db.prepare('INSERT INTO chats (id, meeting_id, title, created_at) VALUES (?, ?, ?, ?)').run(chat.id, chat.meetingId, chat.title, chat.createdAt);
  return chat;
}

export function getChat(db: Db, id: string): (Chat & { messages: ChatMessage[] }) | null {
  const r = db.prepare('SELECT * FROM chats WHERE id = ?').get(id) as Row | undefined;
  if (!r) return null;
  const messages = (db.prepare('SELECT role, content, created_at FROM chat_messages WHERE chat_id = ? ORDER BY id').all(id) as Row[])
    .map((m) => ({ role: m.role, content: m.content, createdAt: m.created_at }));
  return { ...toChat(r), messages };
}

/** Chats that have at least one message, newest first; for one meeting, or the ones about all meetings. */
export function listChats(db: Db, meetingId: string | null): Chat[] {
  const scope = meetingId === null ? 'c.meeting_id IS NULL' : 'c.meeting_id = ?';
  const rows = db.prepare(`SELECT c.* FROM chats c WHERE ${scope} AND EXISTS (SELECT 1 FROM chat_messages m WHERE m.chat_id = c.id) ORDER BY c.created_at DESC, c.rowid DESC`)
    .all(...(meetingId === null ? [] : [meetingId])) as Row[];
  return rows.map(toChat);
}

export function addMessage(db: Db, chatId: string, role: 'user' | 'assistant', content: string): void {
  db.prepare('INSERT INTO chat_messages (chat_id, role, content, created_at) VALUES (?, ?, ?, ?)').run(chatId, role, content, new Date().toISOString());
}

export function setChatTitle(db: Db, chatId: string, title: string): void {
  db.prepare('UPDATE chats SET title = ? WHERE id = ?').run(clip(title.replace(/\s+/g, ' ').trim(), 80), chatId);
}

export function deleteChat(db: Db, id: string): boolean {
  db.prepare('DELETE FROM chat_messages WHERE chat_id = ?').run(id);
  return db.prepare('DELETE FROM chats WHERE id = ?').run(id).changes > 0;
}
