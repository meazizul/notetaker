import type { Db } from './db.ts';
import type { Meeting, MeetingStatus, MeetingSummary, Metrics, ReportContent, Segment, Settings, Speaker, Template } from './types.ts';

type Row = Record<string, any>;

export type NewMeeting = { id: string; title: string; source: string; startedAt: string; endedAt: string; duration?: number; titleEdited?: boolean };

export function insertMeeting(db: Db, m: NewMeeting): void {
  db.prepare('INSERT INTO meetings (id, title, source, started_at, ended_at, duration, title_edited, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(m.id, m.title, m.source, m.startedAt, m.endedAt, m.duration ?? 0, m.titleEdited ? 1 : 0, new Date().toISOString());
}

export function meetingExists(db: Db, id: string): boolean {
  return db.prepare('SELECT 1 FROM meetings WHERE id = ?').get(id) !== undefined;
}

export type MeetingPatch = Partial<{
  title: string; titleEdited: boolean; status: MeetingStatus; error: string | null; template: Template;
  report: ReportContent | null; metrics: Metrics | null; notes: string; warnings: string[]; duration: number;
}>;

const COLUMNS: Record<keyof MeetingPatch, [string, (v: any) => any]> = {
  title: ['title', (v) => v],
  titleEdited: ['title_edited', (v) => (v ? 1 : 0)],
  status: ['status', (v) => v],
  error: ['error', (v) => v],
  template: ['template', (v) => v],
  report: ['report_json', (v) => (v === null ? null : JSON.stringify(v))],
  metrics: ['metrics_json', (v) => (v === null ? null : JSON.stringify(v))],
  notes: ['notes', (v) => v],
  warnings: ['warnings_json', (v) => JSON.stringify(v)],
  duration: ['duration', (v) => v],
};

export function updateMeeting(db: Db, id: string, patch: MeetingPatch): void {
  const sets: string[] = [];
  const values: any[] = [];
  for (const [key, value] of Object.entries(patch) as [keyof MeetingPatch, any][]) {
    if (value === undefined) continue;
    const [column, encode] = COLUMNS[key];
    sets.push(`${column} = ?`);
    values.push(encode(value));
  }
  if (sets.length) db.prepare(`UPDATE meetings SET ${sets.join(', ')} WHERE id = ?`).run(...values, id);
}

export function replaceSegments(db: Db, id: string, segments: Segment[]): void {
  db.prepare('DELETE FROM segments WHERE meeting_id = ?').run(id);
  const insert = db.prepare('INSERT INTO segments (meeting_id, idx, speaker, start_s, end_s, text) VALUES (?, ?, ?, ?, ?, ?)');
  for (const s of segments) insert.run(id, s.idx, s.speaker, s.start, s.end, s.text);
}

export function getSegments(db: Db, id: string): Segment[] {
  return (db.prepare('SELECT idx, speaker, start_s, end_s, text FROM segments WHERE meeting_id = ? ORDER BY idx').all(id) as Row[])
    .map((r) => ({ idx: r.idx, speaker: r.speaker, start: r.start_s, end: r.end_s, text: r.text }));
}

export function getSpeakers(db: Db, id: string): Speaker[] {
  return (db.prepare('SELECT key, name, is_owner FROM speakers WHERE meeting_id = ? ORDER BY is_owner DESC, key').all(id) as Row[])
    .map((r) => ({ key: r.key, name: r.name, isOwner: r.is_owner === 1 }));
}

export function saveSpeaker(db: Db, id: string, s: Speaker): void {
  db.prepare('INSERT INTO speakers (meeting_id, key, name, is_owner) VALUES (?, ?, ?, ?) ON CONFLICT (meeting_id, key) DO UPDATE SET name = excluded.name')
    .run(id, s.key, s.name, s.isOwner ? 1 : 0);
}

function folderIds(db: Db, id: string): string[] {
  return (db.prepare('SELECT folder_id FROM meeting_folders WHERE meeting_id = ? ORDER BY folder_id').all(id) as Row[]).map((r) => r.folder_id);
}

const parse = <T>(json: string | null): T | null => (json ? (JSON.parse(json) as T) : null);

function toSummary(db: Db, r: Row): MeetingSummary {
  const metrics = parse<Metrics>(r.metrics_json);
  return {
    id: r.id, title: r.title, source: r.source, startedAt: r.started_at, endedAt: r.ended_at, duration: r.duration,
    status: r.status, error: r.error, score: metrics ? metrics.scores.report : null,
    speakers: getSpeakers(db, r.id), folderIds: folderIds(db, r.id),
  };
}

export function getMeeting(db: Db, id: string): Meeting | null {
  const r = db.prepare('SELECT * FROM meetings WHERE id = ?').get(id) as Row | undefined;
  if (!r) return null;
  return {
    ...toSummary(db, r),
    template: r.template,
    report: parse<ReportContent>(r.report_json),
    metrics: parse<Metrics>(r.metrics_json),
    segments: getSegments(db, id),
    notes: r.notes,
    warnings: parse<string[]>(r.warnings_json) ?? [],
  };
}

export function isTitleEdited(db: Db, id: string): boolean {
  return (db.prepare('SELECT title_edited FROM meetings WHERE id = ?').get(id) as Row | undefined)?.title_edited === 1;
}

export type MeetingFilter = { tab?: 'reports' | 'incomplete'; q?: string; from?: string; to?: string; source?: string; folder?: string };

export function listMeetings(db: Db, f: MeetingFilter = {}): MeetingSummary[] {
  const where: string[] = [f.tab === 'incomplete' ? "status != 'ready'" : "status = 'ready'"];
  const values: any[] = [];
  if (f.q) { where.push("title LIKE ? ESCAPE '\\'"); values.push(`%${f.q.replace(/[\\%_]/g, '\\$&')}%`); }
  if (f.from) { where.push('started_at >= ?'); values.push(f.from); }
  if (f.to) { where.push('started_at <= ?'); values.push(f.to); }
  if (f.source) { where.push('source = ?'); values.push(f.source); }
  if (f.folder) { where.push('id IN (SELECT meeting_id FROM meeting_folders WHERE folder_id = ?)'); values.push(f.folder); }
  const rows = db.prepare(`SELECT * FROM meetings WHERE ${where.join(' AND ')} ORDER BY started_at DESC`).all(...values) as Row[];
  return rows.map((r) => toSummary(db, r));
}

const DEFAULT_SETTINGS: Settings = { ownerName: 'You', model: 'sonnet', language: 'auto' };

export function getSettings(db: Db): Settings {
  const stored = Object.fromEntries((db.prepare('SELECT key, value FROM settings').all() as Row[]).map((r) => [r.key, r.value]));
  return {
    ownerName: stored.ownerName || DEFAULT_SETTINGS.ownerName,
    model: stored.model || DEFAULT_SETTINGS.model,
    language: stored.language || DEFAULT_SETTINGS.language,
  };
}

export function putSettings(db: Db, patch: Partial<Settings>): Settings {
  const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value');
  for (const key of ['ownerName', 'model', 'language'] as const) {
    const value = patch[key];
    if (typeof value === 'string' && value.trim()) upsert.run(key, value.trim());
  }
  return getSettings(db);
}

// ---- folders ----

import { randomUUID } from 'node:crypto';
import type { Folder } from './types.ts';

export function listFolders(db: Db): Folder[] {
  return (db.prepare(`SELECT f.id, f.name, f.created_at, (SELECT COUNT(*) FROM meeting_folders mf WHERE mf.folder_id = f.id) AS n
                      FROM folders f ORDER BY f.name COLLATE NOCASE`).all() as Row[])
    .map((r) => ({ id: r.id, name: r.name, createdAt: r.created_at, reportCount: r.n }));
}

export function createFolder(db: Db, name: string): Folder {
  const folder = { id: randomUUID(), name, createdAt: new Date().toISOString(), reportCount: 0 };
  db.prepare('INSERT INTO folders (id, name, created_at) VALUES (?, ?, ?)').run(folder.id, folder.name, folder.createdAt);
  return folder;
}

export function renameFolder(db: Db, id: string, name: string): boolean {
  return db.prepare('UPDATE folders SET name = ? WHERE id = ?').run(name, id).changes > 0;
}

export function deleteFolder(db: Db, id: string): boolean {
  db.prepare('DELETE FROM meeting_folders WHERE folder_id = ?').run(id);
  return db.prepare('DELETE FROM folders WHERE id = ?').run(id).changes > 0;
}

export function setMeetingFolders(db: Db, meetingId: string, folderIds: string[]): void {
  db.prepare('DELETE FROM meeting_folders WHERE meeting_id = ?').run(meetingId);
  const insert = db.prepare('INSERT OR IGNORE INTO meeting_folders (meeting_id, folder_id) SELECT ?, id FROM folders WHERE id = ?');
  for (const f of folderIds) insert.run(meetingId, f);
}

export function deleteMeeting(db: Db, id: string): void {
  db.prepare('DELETE FROM chat_messages WHERE chat_id IN (SELECT id FROM chats WHERE meeting_id = ?)').run(id);
  for (const table of ['chats', 'segments', 'speakers', 'meeting_folders']) db.prepare(`DELETE FROM ${table} WHERE meeting_id = ?`).run(id);
  db.prepare('DELETE FROM meetings WHERE id = ?').run(id);
}
